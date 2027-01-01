"""Command line entry point.

    python -m bilic_engine dump FONT [--glyph NAME ...] [--all-glyphs] [--indent N]
    python -m bilic_engine serve                         JSON-RPC for the app
    python -m bilic_engine mcp [--standalone|--connect]  MCP for AI apps
    python -m bilic_engine proof JOB.json                print a proof PDF (run by the engine)

Prints a JSON document with the font summary and the requested glyphs.
"""

from __future__ import annotations

import argparse
import json
import sys

from .ffloader import load_fontforge
from .model import font_to_dict, glyph_to_dict


def dump(path: str, glyph_names: list[str], all_glyphs: bool) -> dict:
    fontforge = load_fontforge()
    font = fontforge.open(path)
    try:
        doc = {"font": font_to_dict(font)}
        if all_glyphs:
            glyph_names = [g.glyphname for g in font.glyphs()]
        glyphs = {}
        missing = []
        for name in glyph_names:
            if name in font:
                glyphs[name] = glyph_to_dict(font[name])
            else:
                missing.append(name)
        if glyph_names:
            doc["glyphs"] = glyphs
        if missing:
            doc["missingGlyphs"] = missing
        return doc
    finally:
        font.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="bilic-engine")
    sub = parser.add_subparsers(dest="command", required=True)
    p_dump = sub.add_parser("dump", help="print a font (and glyphs) as JSON")
    p_dump.add_argument("font", help="font file: .sfd, .otf, .ttf, .ufo, ...")
    p_dump.add_argument("--glyph", "-g", action="append", default=[], help="glyph name; repeatable")
    p_dump.add_argument("--all-glyphs", action="store_true", help="include every glyph")
    p_dump.add_argument("--indent", type=int, default=2)
    sub.add_parser("serve", help="run the JSON-RPC server on stdin/stdout (used by the app)")
    p_mcp = sub.add_parser("mcp", help="run the MCP server on stdin/stdout (for AI apps such as Claude Desktop)")
    mode = p_mcp.add_mutually_exclusive_group()
    mode.add_argument("--standalone", action="store_true", help="always run an engine of its own")
    mode.add_argument("--connect", action="store_true", help="only connect to the running app")
    p_proof = sub.add_parser("proof", help="print a proof PDF from a job file (run by the engine)")
    p_proof.add_argument("job", help="job file written by font.proofPdf")
    args = parser.parse_args(argv)

    if args.command == "proof":
        from .commands.output_commands import run_proof_job

        return run_proof_job(args.job)

    if args.command == "serve":
        from .rpc import serve_stdio

        return serve_stdio()
    if args.command == "mcp":
        from .mcp.stdio import serve as serve_mcp

        return serve_mcp("standalone" if args.standalone else "connect" if args.connect else "auto")

    try:
        doc = dump(args.font, args.glyph, args.all_glyphs)
    except (ImportError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    json.dump(doc, sys.stdout, indent=args.indent or None, ensure_ascii=False)
    sys.stdout.write("\n")
    return 2 if doc.get("missingGlyphs") else 0


if __name__ == "__main__":
    sys.exit(main())
