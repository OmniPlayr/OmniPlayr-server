import asyncio
import json
import os
import socket
import subprocess
import time

from functools import cache
from ipaddress import IPv4Address
from pathlib import Path
from api.helpers.db import get_conn
from api.helpers.log import log

DISCOVERY_DIR = Path("/discovery")
DISCOVERY_FILE = DISCOVERY_DIR / "server.json"


def docker_command(*args):
    return subprocess.check_output(
        ["docker", *args],
        text=True,
        timeout=10
    ).strip()


@cache
def discovery_supported():
    return "docker desktop" not in docker_command("info", "--format", "{{.OperatingSystem}}").lower()


def get_frontend_binding():
    container = json.loads(
        docker_command("inspect", "--type", "container", socket.gethostname())
    )[0]

    project = container["Config"]["Labels"][
        "com.docker.compose.project"
    ]

    frontend_ids = docker_command(
        "ps",
        "--filter", f"label=com.docker.compose.project={project}",
        "--filter", "label=com.docker.compose.service=frontend",
        "--format", "{{.ID}}"
    ).splitlines()

    if not frontend_ids:
        return None

    frontend = json.loads(
        docker_command("inspect", frontend_ids[0])
    )[0]

    ports = frontend["NetworkSettings"]["Ports"]

    bindings = ports.get("8223/tcp") or []

    published = []
    for binding in bindings:
        try:
            ip = IPv4Address(binding["HostIp"])
            port = int(binding["HostPort"])
        except (KeyError, ValueError):
            continue
        if not ip.is_loopback:
            published.append((port, str(ip)))

    if not published:
        return None

    return min(published, key=lambda binding: (binding[0] != 8223, binding[1] != "0.0.0.0", binding))


def get_server_information():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT name, uuid FROM server WHERE id = 1"
            )
            server = cur.fetchone()

    if not server:
        return None

    binding = get_frontend_binding()

    if not binding:
        return None

    port, host_ip = binding
    return {
        "id": str(server["uuid"]),
        "name": server["name"],
        "port": port,
        "host_ip": host_ip,
        "protocol": "http",
        "updated_at": time.time()
    }


def update_discovery_file():
    information = get_server_information()

    if not information:
        DISCOVERY_FILE.unlink(missing_ok=True)
        return

    DISCOVERY_DIR.mkdir(parents=True, exist_ok=True)

    temporary = DISCOVERY_FILE.with_suffix(".tmp")

    temporary.write_text(
        json.dumps(information),
        encoding="utf-8"
    )

    os.replace(temporary, DISCOVERY_FILE)


async def discovery_loop():
    if not DISCOVERY_DIR.is_dir():
        return

    while True:
        try:
            if not await asyncio.to_thread(discovery_supported):
                DISCOVERY_FILE.unlink(missing_ok=True)
                log("LAN discovery requires Docker Engine with direct access to the host interfaces", "info", "discovery")
                return
            await asyncio.to_thread(update_discovery_file)
        except Exception as error:
            log(
                f"Discovery update failed: {error}",
                "warning",
                "discovery"
            )

        await asyncio.sleep(10)
