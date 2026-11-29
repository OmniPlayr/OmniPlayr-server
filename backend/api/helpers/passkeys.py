import json
from hashlib import sha256
from ipaddress import ip_address
from urllib.parse import urlsplit

from fastapi import HTTPException
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import parse_authentication_credential_json
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from api.helpers.db import get_conn


def relying_party(origin: str) -> str:
    # The browser Origin describes the UI even when the API is behind a proxy.
    try:
        url = urlsplit(origin)
        host = url.hostname
        port = url.port
    except ValueError:
        raise HTTPException(400, "Invalid passkey origin") from None

    authority = f"[{host}]" if host and ":" in host else host
    if port is not None:
        authority = f"{authority}:{port}"
    if (
        not host
        or origin != f"{url.scheme}://{authority}"
        or not (url.scheme == "https" or (url.scheme == "http" and (host == "localhost" or host.endswith(".localhost"))))
    ):
        raise HTTPException(400, "Passkeys require an HTTPS hostname or localhost")
    try:
        ip_address(host)
    except ValueError:
        return host
    raise HTTPException(400, "Passkeys require a hostname such as localhost")


def save_challenge(account_id, origin, purpose, options, session_hash=b""):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM passkey_challenges WHERE expires_at <= NOW()")
        cur.execute(
            """
            INSERT INTO passkey_challenges (account_id, origin, purpose, challenge, session_hash, expires_at)
            SELECT id, %s, %s, %s, %s, NOW() + INTERVAL '5 minutes' FROM accounts WHERE id = %s
            """,
            (origin, purpose, options.challenge, session_hash, account_id),
        )
        if not cur.rowcount:
            raise HTTPException(401, "Passkey verification failed")
        conn.commit()
    return json.loads(options_to_json(options))


def consume_challenge(account_id, origin, purpose, challenge, session_hash=b""):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM passkey_challenges
            WHERE challenge = %s AND account_id = %s AND origin = %s AND purpose = %s
              AND session_hash = %s AND expires_at > NOW()
            RETURNING challenge
            """,
            (challenge, account_id, origin, purpose, session_hash),
        )
        accepted = cur.fetchone() is not None
        conn.commit()
    if not accepted:
        raise HTTPException(401, "Passkey challenge expired or invalid")


def list_passkeys(account_id: int):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT id, name, rp_id, created_at FROM account_passkeys WHERE account_id = %s ORDER BY id",
            (account_id,),
        )
        return cur.fetchall()


def delete_passkey(account_id: int, passkey_id: int):
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("DELETE FROM account_passkeys WHERE account_id = %s AND id = %s", (account_id, passkey_id))
        if not cur.rowcount:
            raise HTTPException(404, "Passkey not found")
        conn.commit()


def credential_descriptors(cur, account_id, rp_id):
    cur.execute(
        "SELECT credential_id FROM account_passkeys WHERE account_id = %s AND rp_id = %s ORDER BY id",
        (account_id, rp_id),
    )
    return [PublicKeyCredentialDescriptor(id=bytes(row["credential_id"])) for row in cur.fetchall()]


def registration_options(account_id: int, origin: str, token: str):
    rp_id = relying_party(origin)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT accounts.name, server.uuid FROM accounts CROSS JOIN server WHERE accounts.id = %s AND server.id = 1",
            (account_id,),
        )
        account = cur.fetchone()
        if account is None:
            raise HTTPException(401, "Unauthorized")
        excluded = credential_descriptors(cur, account_id, rp_id)

    user_id = sha256(f"{account['uuid']}:{account_id}".encode()).digest()
    options = generate_registration_options(
        rp_id=rp_id,
        rp_name="OmniPlayr",
        user_id=user_id,
        user_name=account["name"],
        exclude_credentials=excluded,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    return save_challenge(account_id, origin, "register", options, sha256(token.encode()).digest())


def register_passkey(account_id: int, origin: str, token: str, challenge: bytes, credential: dict, name: str):
    rp_id = relying_party(origin)
    consume_challenge(account_id, origin, "register", challenge, sha256(token.encode()).digest())
    try:
        verified = verify_registration_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=rp_id,
            expected_origin=origin,
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, TypeError) as exc:
        raise HTTPException(400, "Invalid passkey registration") from exc

    with get_conn() as conn, conn.cursor() as cur:
        # Serialize enrollment with sign-ins that would otherwise skip the second factor.
        cur.execute("SELECT id FROM accounts WHERE id = %s FOR NO KEY UPDATE", (account_id,))
        if cur.fetchone() is None:
            raise HTTPException(401, "Unauthorized")
        cur.execute(
            "SELECT id FROM account_tokens WHERE account_id = %s AND token = %s AND NOT revoked FOR SHARE",
            (account_id, token),
        )
        if cur.fetchone() is None:
            raise HTTPException(401, "Unauthorized")
        cur.execute(
            """
            INSERT INTO account_passkeys (account_id, rp_id, credential_id, public_key, sign_count, name)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (rp_id, credential_id) DO NOTHING
            RETURNING id, name, rp_id, created_at
            """,
            (account_id, rp_id, verified.credential_id, verified.credential_public_key, verified.sign_count, name),
        )
        passkey = cur.fetchone()
        if passkey is None:
            raise HTTPException(409, "Passkey already registered")
        conn.commit()
    return passkey


def authentication_options(account_id: int, origin: str, with_pin: bool):
    rp_id = relying_party(origin)
    with get_conn() as conn, conn.cursor() as cur:
        allowed = credential_descriptors(cur, account_id, rp_id)
    if not allowed:
        raise HTTPException(404, "No passkeys for this account on this host")
    options = generate_authentication_options(
        rp_id=rp_id,
        allow_credentials=allowed,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return save_challenge(account_id, origin, "pin_login" if with_pin else "login", options)


def authenticate_passkey(account_id: int, origin: str, with_pin: bool, challenge: bytes, credential: dict):
    rp_id = relying_party(origin)
    consume_challenge(account_id, origin, "pin_login" if with_pin else "login", challenge)

    try:
        assertion = parse_authentication_credential_json(credential)
    except (WebAuthnException, ValueError, TypeError) as exc:
        raise HTTPException(401, "Passkey verification failed") from exc

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, public_key, sign_count FROM account_passkeys
            WHERE account_id = %s AND rp_id = %s AND credential_id = %s FOR UPDATE
            """,
            (account_id, rp_id, assertion.raw_id),
        )
        key = cur.fetchone()
        if key is None:
            raise HTTPException(401, "Passkey verification failed")
        try:
            verified = verify_authentication_response(
                credential=assertion,
                expected_challenge=challenge,
                expected_rp_id=rp_id,
                expected_origin=origin,
                credential_public_key=bytes(key["public_key"]),
                credential_current_sign_count=key["sign_count"],
                require_user_verification=True,
            )
        except (WebAuthnException, ValueError, TypeError) as exc:
            raise HTTPException(401, "Passkey verification failed") from exc
        cur.execute(
            "UPDATE account_passkeys SET sign_count = %s WHERE id = %s",
            (verified.new_sign_count, key["id"]),
        )
        conn.commit()
