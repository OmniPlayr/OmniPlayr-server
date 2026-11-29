from fastapi import APIRouter, HTTPException, Depends, Header, Request, Response
from pydantic import BaseModel, Field
from webauthn.helpers import base64url_to_bytes

from api.helpers.server import verify_auth, match_account, get_token_user
from api.helpers.log import log
from api.helpers.admin import verify_admin

from api.helpers.config import get_config

from api.helpers.account import (
    list_accounts,
    get_account,
    create_account,
    update_account,
    delete_account,
    create_account_token,
    revoke_token,
    delete_account_token,
    delete_profile_picture,
    verify_account_password,
    create_2fa_setup,
    verify_2fa_code,
    delete_2fa,
    has_backup_codes,
    create_backup_codes,
)
from api.helpers.notifications import notify_once_sync
from api.helpers import passkeys

router = APIRouter()

class AccountCreate(BaseModel):
    name: str
    role: str = "user"
    avatar_b64: str | None = None

class Account2FaVerify(BaseModel):
    code: str

class AccountUpdate(BaseModel):
    role: str | None = None
    avatar_b64: str | None = None
    nickname: str | None = None
    about: str | None = None
    password: str | None = None
    old_password: str | None = None
    
class AccountLogin(BaseModel):
    user_id: int
    password: str | None = None
    twofa_code: str | None = None
    backup_code: str | None = None

class AccountRevokeAll(BaseModel):
    user_id: int
    
class AccountRevoke(BaseModel):
    token: str

class PasskeyLoginOptions(BaseModel):
    user_id: int
    with_pin: bool = False

class PasskeyResponse(BaseModel):
    challenge: str = Field(min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    credential: dict

    def challenge_bytes(self) -> bytes:
        try:
            return base64url_to_bytes(self.challenge)
        except ValueError:
            raise HTTPException(400, "Invalid passkey challenge") from None

class PasskeyLogin(PasskeyResponse):
    user_id: int
    password: str | None = None

class PasskeyRegistration(PasskeyResponse):
    name: str = Field(max_length=80)


def passkey_owner(auth=Depends(verify_auth), token: str = Header(..., alias="X-Account-Token")):
    account_id = get_token_user(token) if auth else None
    if account_id is None:
        raise HTTPException(401, "Unauthorized")
    return account_id, token


@router.get("/me/passkeys")
def get_passkeys(owner=Depends(passkey_owner)):
    return passkeys.list_passkeys(owner[0])


@router.post("/me/passkeys/options")
def get_passkey_registration_options(request: Request, owner=Depends(passkey_owner)):
    account_id, token = owner
    return passkeys.registration_options(account_id, request.headers.get("origin", ""), token)


@router.post("/me/passkeys", status_code=201)
def create_passkey(body: PasskeyRegistration, request: Request, owner=Depends(passkey_owner)):
    name = body.name.strip()
    if not name or "\x00" in name:
        raise HTTPException(422, "A passkey name is required")
    account_id, token = owner
    return passkeys.register_passkey(
        account_id, request.headers.get("origin", ""), token, body.challenge_bytes(), body.credential, name,
    )


@router.delete("/me/passkeys/{passkey_id}", status_code=204)
def remove_passkey(passkey_id: int, owner=Depends(passkey_owner)):
    passkeys.delete_passkey(owner[0], passkey_id)


@router.post("/passkey_login/options")
def get_passkey_login_options(body: PasskeyLoginOptions, request: Request, auth=Depends(verify_auth)):
    if not auth:
        raise HTTPException(401, "Unauthorized")
    return passkeys.authentication_options(body.user_id, request.headers.get("origin", ""), body.with_pin)


@router.post("/passkey_login")
def login_passkey(body: PasskeyLogin, request: Request, auth=Depends(verify_auth)):
    if not auth:
        raise HTTPException(401, "Unauthorized")
    with_pin = body.password is not None
    if with_pin and verify_account_password(body.user_id, body.password) != "match":
        raise HTTPException(401, "Unauthorized")
    passkeys.authenticate_passkey(
        body.user_id, request.headers.get("origin", ""), with_pin, body.challenge_bytes(), body.credential,
    )
    return issue_login_token(body.user_id, request, password_protected=with_pin)

@router.get("/", name="get_accounts")
def get_accounts(passkey_host: str | None = None, auth=Depends(verify_auth)):
    log("GET /accounts requested", "debug", "module.account")
    if not auth:
        log("GET /accounts: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    log("GET /accounts: auth ok, fetching all accounts", "debug", "module.account")
    result = list_accounts(passkey_host)
    log(f"GET /accounts: returning {len(result)} account(s)", "debug", "module.account")
    return result

@router.post("/login")
def login(body: AccountLogin, request: Request, auth=Depends(verify_auth)):
    
    log(f"POST /accounts/login requested for user_id={body.user_id}", "debug", "module.account")

    if not auth:
        log("POST /accounts/login: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    password_protected = False
        
    auth_result = verify_account_password(body.user_id, body.password)

    if auth_result in ("not_found", "no_match"):
        log(f"POST /accounts/login: auth failed for user_id={body.user_id}", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    elif auth_result == "match":
        log(f"POST /accounts/login: auth ok for user_id={body.user_id}", "debug", "module.account")
        password_protected = True
    else:
        log(f"POST /accounts/login: no password for user_id={body.user_id}", "debug", "module.account")
        password_protected = False
        
    result_2fa = verify_2fa_code(body.user_id, body.twofa_code, False, body.backup_code)
    
    if result_2fa == "failed":
        log(f"POST /accounts/login: 2fa failed for user_id={body.user_id}", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    elif result_2fa == "success":
        log(f"POST /accounts/login: 2fa ok for user_id={body.user_id}", "debug", "module.account")

    return issue_login_token(
        body.user_id, request, password_protected, require_no_passkeys=result_2fa != "success",
    )


def issue_login_token(user_id: int, request: Request, password_protected: bool, *, require_no_passkeys: bool = False):
    useragent = ""
    ip_address = ""
    
    if get_config("user_authentication.log_ip_adresses"):
        ip_address = request.client.host if request.client else ""
    
    if get_config("user_authentication.log_user_agents"):
        useragent = request.headers.get("user-agent", "")
        
    result = create_account_token(
        user_id,
        password_protected,
        useragent,
        ip_address,
        require_no_passkeys=require_no_passkeys,
    )
    if result is None:
        raise HTTPException(status_code=401, detail="Passkey or authenticator required")

    uses_backup_codes = get_config("2fa.backup_codes", True)
    if uses_backup_codes:
        account = get_account(user_id)
        if account and account.get("two_factor_enabled") and not has_backup_codes(user_id):
            result["no_backup_codes"] = True
            notify_once_sync(
                user_id,
                "backup_codes_missing",
                "ShieldAlert",
                "Save your backup codes",
                "You do not have any 2FA backup codes yet. Create and save them so you can still sign in if you lose access to your authenticator app.",
                "internal",
                "/settings/accounts/backup-codes",
            )

    return result


@router.post("/{account_id}/backup_codes", status_code=201)
def generate_backup_codes(account_id: str, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log(f"POST /accounts/{account_id}/backup_codes requested", "debug", "module.account")
    if not auth:
        log(f"POST /accounts/{account_id}/backup_codes: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not x_account_token:
        log(f"POST /accounts/{account_id}/backup_codes: missing account token header", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")

    if account_id == "me":
        resolved_id = get_token_user(x_account_token)
        if not resolved_id:
            raise HTTPException(status_code=401, detail="Unauthorized")
    else:
        try:
            resolved_id = int(account_id)
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid account ID")

    existing = get_account(resolved_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Account not found")
    if not match_account(resolved_id, x_account_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not existing.get("two_factor_enabled"):
        raise HTTPException(status_code=400, detail="2FA is not enabled")
    if has_backup_codes(resolved_id):
        raise HTTPException(status_code=409, detail="Backup codes already exist")

    codes = create_backup_codes(resolved_id)
    log(f"POST /accounts/{account_id}/backup_codes: created {len(codes)} backup code(s)", "debug", "module.account")
    return {"backup_codes": codes}

@router.post("/verify_password")
def password_verify(body: AccountLogin, auth=Depends(verify_auth)):
    log("POST /accounts/verify_password requested", "debug", "module.account")
    if not auth:
        log("POST /accounts/verify_password: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    log("POST /accounts/verify_password: auth ok, verifying password", "debug", "module.account")
    result = verify_account_password(body.user_id, body.password)
    log("POST /accounts/verify_password: password verified", "debug", "module.account")
    return result

@router.post("/revoke")
def revoke(body: AccountRevoke, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log("POST /accounts/revoke requested", "debug", "module.account")
    if not auth:
        log("POST /accounts/revoke: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    log("POST /accounts/revoke: auth ok, revoking token", "debug", "module.account")
    result = revoke_token(get_token_user(x_account_token), body.token)
    log("POST /accounts/revoke: token revoked", "debug", "module.account")
    return result

@router.post("/revoke_all")
def revoke_all(body: AccountRevokeAll, auth=Depends(verify_admin)):
    log("POST /accounts/revoke_all requested", "debug", "module.account")
    if not auth:
        log("POST /accounts/revoke_all: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    log("POST /accounts/revoke_all: auth ok, revoking all tokens", "debug", "module.account")
    result = revoke_token(body.user_id, None, True)
    log("POST /accounts/revoke_all: all tokens revoked", "debug", "module.account")
    return result

@router.post("/delete_token")
def delete_token(body: AccountRevoke, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log("POST /accounts/delete_token requested", "debug", "module.account")
    if not auth:
        log("POST /accounts/delete_token: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    log("POST /accounts/delete_token: auth ok, deleting revoked token", "debug", "module.account")
    result = delete_account_token(get_token_user(x_account_token), body.token)
    log("POST /accounts/delete_token: revoked token deleted", "debug", "module.account")
    return result

@router.get("/{account_id}", name="get_account")
def get_one_account(account_id: str, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log(f"GET /accounts/{account_id} requested", "debug", "module.account")
    if not auth:
        log(f"GET /accounts/{account_id}: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")

    if account_id == "me":
        log("GET /accounts/me: resolving token to account id", "debug", "module.account")
        resolved_id = get_token_user(x_account_token)
        if not resolved_id:
            log("GET /accounts/me: token did not resolve to any account", "debug", "module.account")
            raise HTTPException(status_code=401, detail="Unauthorized")
        log(f"GET /accounts/me: resolved to account id={resolved_id}", "debug", "module.account")
    else:
        try:
            resolved_id = int(account_id)
            log(f"GET /accounts/{account_id}: parsed to int id={resolved_id}", "debug", "module.account")
        except ValueError:
            log(f"GET /accounts/{account_id}: could not parse as int, returning 422", "debug", "module.account")
            raise HTTPException(status_code=422, detail="Invalid account ID")

    log(f"GET /accounts/{account_id}: checking match for resolved_id={resolved_id}", "debug", "module.account")
    if not match_account(resolved_id, x_account_token, True):
        log(f"GET /accounts/{account_id}: match_account failed for resolved_id={resolved_id}", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")

    log(f"GET /accounts/{account_id}: match ok, fetching account data", "debug", "module.account")
    account = get_account(resolved_id)
    if not account:
        log(f"GET /accounts/{account_id}: account resolved_id={resolved_id} not found", "debug", "module.account")
        raise HTTPException(status_code=404, detail="Account not found")
    log(f"GET /accounts/{account_id}: returning account id={resolved_id}", "debug", "module.account")
    return account

@router.post("/", status_code=201)
def create_new_account(body: AccountCreate, auth=Depends(verify_admin)):
    log(f"POST /accounts requested name={body.name!r} role={body.role!r} has_avatar={body.avatar_b64 is not None}", "debug", "module.account")
    if not auth:
        log("POST /accounts: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not body.name.strip():
        log("POST /accounts: name is empty, rejecting", "debug", "module.account")
        raise HTTPException(status_code=400, detail="Name is required")
    if body.role not in ("user", "admin"):
        log(f"POST /accounts: invalid role={body.role!r}", "debug", "module.account")
        raise HTTPException(status_code=400, detail="Role must be 'user' or 'admin'")
    log(f"POST /accounts: validation passed, creating account name={body.name.strip()!r} role={body.role!r}", "debug", "module.account")
    result = create_account(body.name.strip(), body.role, body.avatar_b64)
    log(f"POST /accounts: account created id={result['id']}", "debug", "module.account")
    return result

@router.patch("/{account_id}")
def update_existing_account(account_id: int, body: AccountUpdate, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log(f"PATCH /accounts/{account_id} requested", "debug", "module.account")
    if not auth:
        log(f"PATCH /accounts/{account_id}: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not x_account_token:
        log(f"PATCH /accounts/{account_id}: missing account token header", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")

    log(f"PATCH /accounts/{account_id}: checking account exists", "debug", "module.account")
    existing = get_account(account_id)
    if not existing:
        log(f"PATCH /accounts/{account_id}: account not found", "debug", "module.account")
        raise HTTPException(status_code=404, detail="Account not found")

    log(f"PATCH /accounts/{account_id}: checking match_account", "debug", "module.account")
    if not match_account(account_id, x_account_token, True):
        log(f"PATCH /accounts/{account_id}: match_account failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")

    caller_id = get_token_user(x_account_token)
    caller = get_account(caller_id)

    if body.role is not None:
        if body.role not in ("user", "admin"):
            log(f"PATCH /accounts/{account_id}: invalid role={body.role!r}", "debug", "module.account")
            raise HTTPException(status_code=400, detail="Role must be 'user' or 'admin'")
        if caller["role"] != "admin":
            log(f"PATCH /accounts/{account_id}: non-admin attempted role update", "debug", "module.account")
            raise HTTPException(status_code=403, detail="Forbidden")
        if caller_id == account_id:
            log(f"PATCH /accounts/{account_id}: attempted self role update", "debug", "module.account")
            raise HTTPException(status_code=403, detail="Forbidden")

    if body.password == "" and existing.get("two_factor_enabled"):
        raise HTTPException(status_code=409, detail="Disable two-factor authentication before removing your credential")

    log(f"PATCH /accounts/{account_id}: all checks passed, updating", "debug", "module.account")
    updated = update_account(account_id, None, body.role, body.avatar_b64, body.nickname, body.about, body.password, body.old_password)
    log(f"PATCH /accounts/{account_id}: update complete", "debug", "module.account")
    return updated

@router.get("/{account_id}/2fa", status_code=201)
def enable_2fa(account_id: int, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log(f"GET /accounts/{account_id}/2fa requested", "debug", "module.account")
    if not auth:
        log(f"GET /accounts/{account_id}/2fa: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not x_account_token:
        log(f"GET /accounts/{account_id}/2fa: missing account token header", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"GET /accounts/{account_id}/2fa: checking account exists", "debug", "module.account")
    existing = get_account(account_id)
    if not existing:
        log(f"GET /accounts/{account_id}/2fa: account not found", "debug", "module.account")
        raise HTTPException(status_code=404, detail="Account not found")

    log(f"GET /accounts/{account_id}/2fa: checking match_account", "debug", "module.account")
    if not match_account(account_id, x_account_token):
        log(f"GET /accounts/{account_id}/2fa: match_account failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"GET /accounts/{account_id}/2fa: match ok, enabling 2fa", "debug", "module.account")
    result = create_2fa_setup(account_id)
    log(f"GET /accounts/{account_id}/2fa: 2fa enabled", "debug", "module.account")
    return result

@router.post("/{account_id}/2fa", status_code=201)
def verify_2fa(account_id: int, body: Account2FaVerify, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log(f"POST /accounts/{account_id}/2fa requested", "debug", "module.account")
    if not auth:
        log(f"POST /accounts/{account_id}/2fa: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not x_account_token:
        log(f"POST /accounts/{account_id}/2fa: missing account token header", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"POST /accounts/{account_id}/2fa: checking account exists", "debug", "module.account")
    existing = get_account(account_id)
    if not existing:
        log(f"POST /accounts/{account_id}/2fa: account not found", "debug", "module.account")
        raise HTTPException(status_code=404, detail="Account not found")

    log(f"POST /accounts/{account_id}/2fa: checking match_account", "debug", "module.account")
    if not match_account(account_id, x_account_token):
        log(f"POST /accounts/{account_id}/2fa: match_account failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"POST /accounts/{account_id}/2fa: match ok, verifying 2fa", "debug", "module.account")
    result = verify_2fa_code(account_id, body.code, True)
    log(f"POST /accounts/{account_id}/2fa: 2fa verified", "debug", "module.account")
    return result

@router.delete("/{account_id}/2fa", status_code=201)
def disable_2fa(account_id: int, body: Account2FaVerify, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log(f"DELETE /accounts/{account_id}/2fa requested", "debug", "module.account")
    if not auth:
        log(f"DELETE /accounts/{account_id}/2fa: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not x_account_token:
        log(f"DELETE /accounts/{account_id}/2fa: missing account token header", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"DELETE /accounts/{account_id}/2fa: checking account exists", "debug", "module.account")
    existing = get_account(account_id)
    if not existing:
        log(f"DELETE /accounts/{account_id}/2fa: account not found", "debug", "module.account")
        raise HTTPException(status_code=404, detail="Account not found")

    log(f"DELETE /accounts/{account_id}/2fa: checking match_account", "debug", "module.account")
    if not match_account(account_id, x_account_token):
        log(f"DELETE /accounts/{account_id}/2fa: match_account failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"DELETE /accounts/{account_id}/2fa: match ok, disabling 2fa", "debug", "module.account")
    result = delete_2fa(account_id, body.code)
    log(f"DELETE /accounts/{account_id}/2fa: 2fa disabled", "debug", "module.account")
    return result

@router.delete("/{account_id}/pfp", status_code=204)
def delete_existing_account_pfp(account_id: int, auth=Depends(verify_admin)):
    log(f"DELETE /accounts/{account_id}/pfp requested", "debug", "module.account")
    if not auth:
        log(f"DELETE /accounts/{account_id}/pfp: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")

    log(f"DELETE /accounts/{account_id}/pfp: checking account exists", "debug", "module.account")
    existing = get_account(account_id)
    if not existing:
        log(f"DELETE /accounts/{account_id}/pfp: account not found", "debug", "module.account")
        raise HTTPException(status_code=404, detail="Account not found")

    log(f"DELETE /accounts/{account_id}/pfp: deleting pfp", "debug", "module.account")
    delete_profile_picture(account_id)
    log(f"DELETE /accounts/{account_id}/pfp: pfp deleted", "debug", "module.account")
    return

@router.delete("/{account_id}", status_code=204)
def delete_existing_account(account_id: int, auth=Depends(verify_auth), x_account_token: str = Header(..., alias="X-Account-Token")):
    log(f"DELETE /accounts/{account_id} requested", "debug", "module.account")
    if not auth:
        log(f"DELETE /accounts/{account_id}: auth check failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not x_account_token:
        log(f"DELETE /accounts/{account_id}: missing account token header", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"DELETE /accounts/{account_id}: checking match_account", "debug", "module.account")
    if not match_account(account_id, x_account_token, True):
        log(f"DELETE /accounts/{account_id}: match_account failed", "debug", "module.account")
        raise HTTPException(status_code=401, detail="Unauthorized")
    
    log(f"DELETE /accounts/{account_id}: match ok, deleting", "debug", "module.account")
    if not delete_account(account_id):
        log(f"DELETE /accounts/{account_id}: account not found in db", "debug", "module.account")
        raise HTTPException(status_code=404, detail="Account not found")
    else:
        log(f"DELETE /accounts/{account_id}: deleted successfully", "debug", "module.account")
        return Response(status_code=204)
