"""Render a candidate Mac launchd plist to stdout only."""

import argparse
import plistlib
import re
import sys


def render(host: str, user: str, ssh_port: str, remote_port: str, hub_port: str) -> bytes:
    label = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    if len(host) > 253 or not all(re.fullmatch(label, part) for part in host.split(".")):
        raise ValueError("expected a plain SSH hostname")
    if not re.fullmatch(r"[a-z_][a-z0-9_-]{0,31}", user):
        raise ValueError("expected a simple SSH username")
    for port in (ssh_port, remote_port, hub_port):
        if not re.fullmatch(r"[1-9][0-9]{0,4}", port) or int(port) > 65535:
            raise ValueError("expected a decimal port in 1..65535")

    return plistlib.dumps(
        {
            "Label": "local.jimeng.reverse",
            "RunAtLoad": True,
            "KeepAlive": True,
            "ThrottleInterval": 30,
            "ProgramArguments": [
                "/usr/bin/ssh",
                "-F",
                "/dev/null",
                "-NT",
                "-o",
                "BatchMode=yes",
                "-o",
                "StrictHostKeyChecking=yes",
                "-o",
                "ExitOnForwardFailure=yes",
                "-o",
                "ConnectTimeout=10",
                "-o",
                "ServerAliveInterval=15",
                "-o",
                "ServerAliveCountMax=3",
                "-o",
                "ForwardAgent=no",
                "-o",
                "ForwardX11=no",
                "-o",
                "LogLevel=ERROR",
                "-p",
                ssh_port,
                "-l",
                user,
                "-R",
                f"127.0.0.1:{remote_port}:127.0.0.1:{hub_port}",
                host,
            ],
        }
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    for name in ("host", "user", "ssh-port", "remote-port", "hub-port"):
        parser.add_argument("--" + name, required=True)
    try:
        output = render(**vars(parser.parse_args()))
    except ValueError as error:
        parser.error(str(error))
    sys.stdout.buffer.write(output)
