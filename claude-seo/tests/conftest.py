import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS = os.path.join(ROOT, "skills", "seo", "scripts")
sys.path.insert(0, SCRIPTS)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# never send fixture traffic through a corporate/sandbox proxy
for var in ("NO_PROXY", "no_proxy"):
    os.environ[var] = ",".join(filter(None, [os.environ.get(var, ""), "127.0.0.1", "localhost"]))

import fixture_server  # noqa: E402


@pytest.fixture(scope="session")
def site():
    server, base = fixture_server.start(0)
    yield base
    server.shutdown()


@pytest.fixture
def fresh_options():
    from seo_toolkit.context import Options

    return Options()
