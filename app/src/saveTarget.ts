// Where File > Save as writes: a .bfp project or a FontForge .sfd.

/** What Save as offers first: a font already kept as .sfd stays .sfd; everything else becomes a .bfp project. */
export function saveKind(savePath: string | null): "bfp" | "sfd" {
  return savePath?.toLowerCase().endsWith(".sfd") ? "sfd" : "bfp";
}

/** The file Save as writes: the name as typed when it ends in .bfp or .sfd, else with the offered extension added. */
export function savedAs(path: string, kind: "bfp" | "sfd"): string {
  return /\.(bfp|sfd)$/i.test(path) ? path : `${path}.${kind}`;
}
