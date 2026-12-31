"""Offline only. Parse a synthetic launchd job without invoking ssh or launchctl."""

import plistlib
import unittest

from tunnel import render

SAMPLE = {
    "host": "ubuntu.invalid",
    "user": "relay",
    "ssh_port": "2222",
    "remote_port": "18081",
    "hub_port": "18080",
}


class OfflineChecks(unittest.TestCase):
    def test_launchd_restarts_foreground_ssh(self) -> None:
        job = plistlib.loads(render(**SAMPLE))
        args = job.pop("ProgramArguments")
        self.assertEqual(
            job,
            {"Label": "local.jimeng.reverse", "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 30},
        )
        self.assertIs(job["KeepAlive"], True)
        self.assertIs(job["RunAtLoad"], True)
        self.assertEqual(args[:4], ["/usr/bin/ssh", "-F", "/dev/null", "-NT"])
        self.assertEqual(
            args[-7:],
            ["-p", "2222", "-l", "relay", "-R", "127.0.0.1:18081:127.0.0.1:18080", "ubuntu.invalid"],
        )
        options = args[4:-7]
        self.assertEqual(options[::2], ["-o"] * 9)
        self.assertCountEqual(
            options[1::2],
            [
                "BatchMode=yes",
                "StrictHostKeyChecking=yes",
                "ExitOnForwardFailure=yes",
                "ConnectTimeout=10",
                "ServerAliveInterval=15",
                "ServerAliveCountMax=3",
                "ForwardAgent=no",
                "ForwardX11=no",
                "LogLevel=ERROR",
            ],
        )

    def test_parameter_mapping(self) -> None:
        job = plistlib.loads(render("second.invalid", "other", "22", "65535", "1"))
        self.assertEqual(
            job["ProgramArguments"][-7:],
            ["-p", "22", "-l", "other", "-R", "127.0.0.1:65535:127.0.0.1:1", "second.invalid"],
        )

    def test_invalid_inputs(self) -> None:
        for key in SAMPLE:
            values = ["", "-R", "a\nb", "user@host", "host -L", "$(id)", "x%h"]
            if key.endswith("_port"):
                values += [
                    "0",
                    "65536",
                    "01",
                    "+22",
                    "２２",
                    "22\n",
                    "*:8080",
                    "0.0.0.0:80",
                    "[::]:80",
                    "10.0.0.1:80",
                    "80:host:80",
                ]
            for value in values:
                with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                    render(**{**SAMPLE, key: value})


if __name__ == "__main__":
    unittest.main(verbosity=2)
