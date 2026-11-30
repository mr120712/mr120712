"""Isola i dati di test in una cartella temporanea prima di importare l'app."""

import os
import tempfile

# Deve avvenire PRIMA che `app.config` costruisca le impostazioni.
os.environ.setdefault("ADS_ENGINE_DATA_DIR", tempfile.mkdtemp(prefix="ads-engine-test-"))
os.environ.setdefault("GOOGLE_ADS_APPLY_ENABLED", "false")
