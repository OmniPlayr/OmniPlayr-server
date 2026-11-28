import json
import socket
import signal
import time
import logging
import threading

from pathlib import Path
from zeroconf import Zeroconf, ServiceInfo, IPVersion

SERVICE_TYPE = "_omniplayr._tcp.local."
DISCOVERY_FILE = Path("/discovery/server.json")

stop_event = threading.Event()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [Discovery] %(message)s"
)

logger = logging.getLogger("discovery")


def get_local_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.connect(("224.0.0.251", 5353))
        return sock.getsockname()[0]


def get_server_information():
    if not DISCOVERY_FILE.exists():
        return None

    data = json.loads(
        DISCOVERY_FILE.read_text(encoding="utf-8")
    )

    if time.time() - data["updated_at"] > 30:
        return None

    return data


def stop(signum, frame):
    stop_event.set()


def main():
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    zeroconf = None
    service = None
    current = None
    current_ip = None

    try:
        while not stop_event.is_set():
            try:
                data = get_server_information()
                ip = data.get("host_ip", "0.0.0.0") if data else None
                if ip == "0.0.0.0":
                    ip = get_local_ip()

                configuration = (
                    data["id"],
                    data["name"],
                    data["port"],
                    data["protocol"],
                    ip
                ) if data else None

                if configuration != current:
                    if service and zeroconf:
                        zeroconf.unregister_service(service)
                        service = None

                    current = None

                    if zeroconf and ip != current_ip:
                        zeroconf.close()
                        zeroconf = None

                    if data:
                        if not zeroconf:
                            zeroconf = Zeroconf(
                                interfaces=[ip],
                                ip_version=IPVersion.V4Only
                            )

                        current_ip = ip

                        new_service = ServiceInfo(
                            type_=SERVICE_TYPE,
                            name=f'OmniPlayr-{data["id"]}.{SERVICE_TYPE}',
                            addresses=[socket.inet_aton(ip)],
                            port=data["port"],
                            server=f'omniplayr-{data["id"]}.local.',
                            properties={
                                "id": data["id"],
                                "name": data["name"],
                                "protocol": data["protocol"],
                                "path": "/"
                            }
                        )

                        zeroconf.register_service(new_service)

                        service = new_service

                        logger.info(
                            "Advertising %s at %s://%s:%s",
                            data["name"],
                            data["protocol"],
                            ip,
                            data["port"]
                        )

                    current = configuration

            except Exception as error:
                logger.warning("Discovery error: %s", error)

            stop_event.wait(5)

    finally:
        if zeroconf:
            try:
                if service:
                    zeroconf.unregister_service(service)
            finally:
                zeroconf.close()


if __name__ == "__main__":
    main()
