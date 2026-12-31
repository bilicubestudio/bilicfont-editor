"""M15.6: family commands for the in-app AI designer (scoped to its font's family) and for MCP clients."""

from __future__ import annotations

from bilic_engine.agent.tools import DESIGN, READ, run_engine_tool
from bilic_engine.commands import REGISTRY
from bilic_engine.mcp.protocol import McpServer

from test_m3_commands import avfont, call, session  # noqa: F401
from test_m5_mcp import Client
from test_m15_compat import square

WGHT = [{"tag": "wght", "minimum": 400, "default": 400, "maximum": 700}]


def ai(session, font_id, command, **args):
    _blocks, is_error, result = run_engine_tool(session, font_id, command, args)
    return is_error, result


def test_ai_works_on_its_own_family(session, avfont, tmp_path):
    call(session, "font.save", fontId=avfont, path=str(tmp_path / "R.sfd"))
    # Every family command that edits or reads is offered; files stay with the user.
    family = {n for n in REGISTRY.names() if n.startswith("family.")}
    assert family - set(DESIGN) == {"family.save", "family.open", "family.exportInstance", "family.exportVariable",
                                    "family.list", "family.linkMaster", "family.removeMaster"}
    assert {"family.checkCompatibility", "family.preview"} <= set(READ)

    err, fam = ai(session, avfont, "family.create", axes=WGHT)
    assert not err
    err, bold = ai(session, avfont, "family.addMaster", familyId=fam["id"], fromFontId=avfont, name="Bold",
                   location={"Weight": 700}, path=str(tmp_path / "B.sfd"))
    assert not err
    bold_id = bold["font"]["id"]
    err, fam_of = ai(session, avfont, "family.ofFont")
    assert not err and fam_of["id"] == fam["id"]
    err, report = ai(session, avfont, "family.checkCompatibility", familyId=fam["id"])
    assert not err and report["compatible"]
    err, p = ai(session, avfont, "family.preview", familyId=fam["id"], text="A", location={"Weight": 550})
    assert not err and p["location"] == {"Weight": 550}
    err, _ = ai(session, avfont, "family.update", familyId=fam["id"], instances=[{"name": "SemiBold", "location": {"Weight": 600}}])
    assert not err
    call(session, "glyph.setOutline", fontId=avfont, name="A", contours=[square(0, 0, 120)], width=420)
    err, r = ai(session, avfont, "family.copyGlyph", familyId=fam["id"], fromFontId=avfont, glyph="A")
    assert not err and r["copiedTo"] == ["Bold"] and call(session, "glyph.get", fontId=bold_id, name="A")["width"] == 420

    # Another font and its family are out of reach.
    other = call(session, "font.new", familyName="Other")["id"]
    call(session, "font.save", fontId=other, path=str(tmp_path / "O.sfd"))
    other_fam = call(session, "family.create", fontId=other, axes=WGHT)
    err, msg = ai(session, avfont, "family.preview", familyId=other_fam["id"], text="A", location={"Weight": 400})
    assert err and "this font's family only" in msg
    err, msg = ai(session, avfont, "family.copyGlyph", familyId=fam["id"], fromFontId=avfont, glyph="A", toFontIds=[other])
    assert err and "not a master" in msg
    err, msg = ai(session, other, "family.copyGlyph", familyId=other_fam["id"], fromFontId=avfont, glyph="A")
    assert err and "not a master" in msg


def test_mcp_offers_every_family_command(session):
    c = Client(McpServer(session))
    c.result("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "pytest"}})
    tools = {t["name"] for t in c.result("tools/list")["tools"]}
    assert {n.replace(".", "_") for n in REGISTRY.names() if n.startswith("family.")} <= tools
    msg = c.result("prompts/get", {"name": "build_masters", "arguments": {"fontId": "f1", "goal": "Light 300 and Bold 700"}})
    text = msg["messages"][0]["content"]["text"]
    assert "Light 300 and Bold 700" in text and "skill://masters-interpolation" in text and "family_exportVariable" in text
    skills = {r["uri"] for r in c.result("resources/list")["resources"]}
    assert "skill://masters-interpolation" in skills
