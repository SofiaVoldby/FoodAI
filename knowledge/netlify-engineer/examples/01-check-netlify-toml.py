"""Worked example 1: check a netlify.toml against FoodAI rules drawn from Netlify's docs.

- Env vars in netlify.toml are not available to functions -> no [build.environment] / [context.*.environment]
  secrets (https://docs.netlify.com/build/functions/environment-variables/).
- Custom headers only apply to static files (https://docs.netlify.com/manage/routing/headers/).
- The manifest needs application/manifest+json (MDN).
Run: python3 01-check-netlify-toml.py [path]
"""
import sys, tomllib, pathlib

SECRET_NAMES = {"ANTHROPIC_API_KEY", "GITHUB_TOKEN", "MEALDB_API_KEY", "SESSION_SECRET", "CONSOLE_PASSWORD_HASH", "JOB_INVOKE_SECRET"}

def check(cfg: dict) -> list[str]:
    errors = []
    build = cfg.get("build", {})
    if build.get("publish") != "public":
        errors.append("build.publish must be 'public'")
    envs = [("build.environment", build.get("environment", {}))]
    envs += [(f"context.{k}.environment", v.get("environment", {})) for k, v in cfg.get("context", {}).items()]
    for where, env in envs:
        for name in env:
            if name in SECRET_NAMES:
                errors.append(f"{name} in {where}: secrets never go in netlify.toml (and functions can't read it there)")
    headers = {h["for"]: {k.lower(): v for k, v in h.get("values", {}).items()} for h in cfg.get("headers", [])}
    csp = headers.get("/*", {}).get("content-security-policy", "")
    for directive in ("default-src 'self'", "connect-src 'self'", "frame-ancestors 'none'"):
        if directive not in csp:
            errors.append(f"CSP for /* is missing {directive!r}")
    if headers.get("/manifest.webmanifest", {}).get("content-type") != "application/manifest+json":
        errors.append("manifest must be served as application/manifest+json")
    for r in cfg.get("redirects", []):
        if "themealdb.com" in r.get("to", ""):
            errors.append("don't proxy TheMealDB with a redirect: the key would sit in a committed file")
    return errors

if __name__ == "__main__":
    path = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).with_name("netlify.toml"))
    good = check(tomllib.loads(path.read_text()))
    assert good == [], good

    bad = tomllib.loads('''
[build]
  publish = "dist"
  [build.environment]
    GITHUB_TOKEN = "x"
[[redirects]]
  from = "/api/meals/*"
  to = "https://www.themealdb.com/api/json/v1/1/:splat"
  status = 200
''')
    errs = check(bad)
    assert len(errs) == 7, errs
    print("OK example netlify.toml passes;", len(errs), "problems caught in the bad one:")
    for e in errs:
        print("  -", e)
