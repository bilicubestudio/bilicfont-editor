import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import license from "../../../LICENSE?raw";
import AppMark from "./AppMark";
import { COPYRIGHT, FONTFORGE_URL, GPL_URL, SOURCE_URL, useAbout } from "../about";
import { useApp } from "../store";
import { useUpdater } from "../updater";

/** A web address shown as selectable text with a Copy button: the app has no way to open a browser. */
function Address({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="about-url">
      <span className="path">{url}</span>
      <button
        className="icon"
        title={copied ? "Copied" : "Copy address"}
        aria-label={`Copy ${url}`}
        onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})}
      >
        <Copy size={13} strokeWidth={1.5} />
      </button>
    </span>
  );
}

/**
 * Help > About: name, version, copyright, the GPL notice with the full license, where the source is, and credit for
 * FontForge, the engine. These are the "Appropriate Legal Notices" GPLv3 asks an interactive program to show.
 */
export default function AboutDialog() {
  const open = useAbout((s) => s.open);
  const setOpen = useAbout((s) => s.setOpen);
  const appVersion = useUpdater((s) => s.appVersion);
  const fontforge = useApp((s) => s.fontforgeVersion);
  const [showLicense, setShowLicense] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    if (!open) setShowLicense(false);
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`dialog about-dialog${showLicense ? " wide" : ""}`}
      onClose={() => setOpen(false)}
      aria-labelledby="about-title"
    >
      <header className="about-head">
        <AppMark className="about-mark" />
        <div>
          <h2 id="about-title">BilicFont Editor</h2>
          <p className="about-version">{appVersion ? `Version ${appVersion}` : "Version unknown"}</p>
        </div>
      </header>
      <p>{COPYRIGHT}</p>
      <p>
        This program is free software: you can redistribute it and/or modify it under the terms of the GNU General
        Public License as published by the Free Software Foundation, either version 3 of the License, or (at your
        option) any later version. It comes with ABSOLUTELY NO WARRANTY.
      </p>
      <div className="about-row">
        <span className="about-label">License</span>
        <Address url={GPL_URL} />
      </div>
      <div className="about-row">
        <span className="about-label">Source code</span>
        <Address url={SOURCE_URL} />
      </div>

      <section className="about-credits">
        <h3>Built on FontForge</h3>
        <p>
          The font engine is FontForge{fontforge ? ` ${fontforge}` : ""}, free software under the GNU General Public
          License version 3 or later, with some files under the BSD 3-Clause License. BilicFont Editor is an
          independent application and is not affiliated with or endorsed by the FontForge project. The licenses of
          all bundled components ship with the app in the engine's licenses folder.
        </p>
        <div className="about-row">
          <span className="about-label">FontForge</span>
          <Address url={FONTFORGE_URL} />
        </div>
      </section>

      {showLicense ? <pre className="about-license">{license}</pre> : null}

      <div className="dialog-buttons">
        <button onClick={() => setShowLicense((v) => !v)}>{showLicense ? "Hide license" : "View license"}</button>
        <button className="default" autoFocus onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
    </dialog>
  );
}
