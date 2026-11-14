"""AURA Fit & Clash backend.

The browser signs in with Supabase Auth and sends its access token to this
server. The server forwards that token to Supabase, so row level security and
``auth.uid()`` keep enforcing every rule in the database. The server adds what a
browser cannot do on its own: AI checks on photos, batched image signing and
scheduled jobs.
"""

__version__ = "1.0.0"
