from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from api.helpers.db import get_conn
from api.helpers.server import verify_auth
from api.helpers.account import update_account, delete_account, create_account

router = APIRouter()


class SetupState(BaseModel):
    current_step: int
    completed: bool = False


class SetupAccountUpdate(BaseModel):
    name: str | None = None
    role: str | None = None
    avatar_b64: str | None = None

class AccountCreate(BaseModel):
    name: str
    role: str = "user"
    avatar_b64: str | None = None

class ServerNameUpdate(BaseModel):
    name: str

# This is to see what state you are on the setup, so you don't loose progress when you refresh and stuff
def _get_state():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT current_step, completed, updated_at FROM setup_state WHERE id = 1")
            return cur.fetchone()

# This is to then save the state so you don't loose progress
# I don't think this is used a lot on the setup frontend at the moment, but it's here in case
def _save_state(step: int, completed: bool):
    with get_conn() as conn:
        with conn.cursor() as cur:
            if completed:
                cur.execute("SELECT 1 FROM accounts WHERE role = 'admin' LIMIT 1")
                if not cur.fetchone():
                    raise HTTPException(status_code=400, detail="At least one admin account is required")
            cur.execute(
                """
                UPDATE setup_state
                SET current_step = %s, completed = %s, updated_at = NOW()
                WHERE id = 1 AND NOT completed
                RETURNING current_step, completed, updated_at
                """,
                (step, completed),
            )
            row = cur.fetchone()
        conn.commit()
    return row


# This is to see what state you are on the setup
@router.get("/state")
def get_setup_state():
    return _get_state()

# This is to then save the state
@router.post("/state")
def save_setup_state(body: SetupState):
    if not 0 <= body.current_step < 5 or body.completed:
        raise HTTPException(status_code=400, detail="Invalid setup step")
    return _save_state(body.current_step, False)


@router.post("/complete")
def complete_setup(auth=Depends(verify_auth)):
    return _save_state(5, True) or _get_state()


# This is to check if the setup has been completed already
def _check_setup_not_completed():
    state = _get_state()
    if state and state["completed"]:
        raise HTTPException(status_code=403, detail="Setup is already completed")

# This is for updating and modifying the accounts in the setup
@router.patch("/accounts/{account_id}")
def setup_update_account(account_id: int, body: SetupAccountUpdate, auth=Depends(verify_auth)):
    _check_setup_not_completed()
    if body.role is not None and body.role not in ("user", "admin"):
        raise HTTPException(status_code=400, detail="Role must be 'user' or 'admin'")
    result = update_account(account_id, body.name, body.role, body.avatar_b64)
    if not result:
        raise HTTPException(status_code=404, detail="Account not found")
    return result

# This is for deleting the accounts in the setup
@router.delete("/accounts/{account_id}", status_code=204)
def setup_delete_account(account_id: int, auth=Depends(verify_auth)):
    _check_setup_not_completed()
    if not delete_account(account_id, True):
        raise HTTPException(status_code=404, detail="Account not found")
    
# This is for creating the accounts in the setup
@router.post("/accounts/create", status_code=201)
def create_new_account(body: AccountCreate, auth=Depends(verify_auth)):
    _check_setup_not_completed()
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Name is required")
    if body.role not in ("user", "admin"):
        raise HTTPException(status_code=400, detail="Role must be 'user' or 'admin'")
    result = create_account(body.name.strip(), body.role, body.avatar_b64)
    return result

@router.get("/server")
def get_setup_server(auth=Depends(verify_auth)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT name FROM server WHERE id = 1"
            )
            return cur.fetchone()


@router.put("/server")
def update_setup_server(
    body: ServerNameUpdate,
    auth=Depends(verify_auth)
):
    name = body.name.strip()

    if not name or not name.isprintable() or len(name.encode("utf-8")) > 63:
        raise HTTPException(
            status_code=400,
            detail="Server name must contain 1 to 63 UTF-8 bytes of printable text"
        )

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT completed FROM setup_state WHERE id = 1 FOR UPDATE"
            )

            state = cur.fetchone()

            if not state or state["completed"]:
                raise HTTPException(
                    status_code=403,
                    detail="Setup is already completed"
                )

            cur.execute(
                """
                UPDATE server
                SET name = %s
                WHERE id = 1
                RETURNING name, uuid
                """,
                (name,)
            )

            server = cur.fetchone()

        conn.commit()

    return server
