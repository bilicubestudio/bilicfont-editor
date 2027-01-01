import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { GUIDE, parseGuide, parseSpans, searchGuide } from "../help/guide";

export const useGuide = create<{ open: boolean; topic: string; show: (open: boolean, topic?: string) => void }>((set) => ({
  open: false,
  topic: GUIDE[0].id,
  show: (open, topic) => set((s) => ({ open, topic: topic ?? s.topic })),
}));

function Line({ text }: { text: string }) {
  return (
    <>
      {parseSpans(text).map((s, i) =>
        s.kind === "bold" ? <strong key={i}>{s.text}</strong> : s.kind === "key" ? <kbd key={i}>{s.text}</kbd> : <span key={i}>{s.text}</span>,
      )}
    </>
  );
}

/** Help > User guide (F1): topics on the left, the chosen one on the right, with a search field over both. */
export default function GuideDialog() {
  const open = useGuide((s) => s.open);
  const topicId = useGuide((s) => s.topic);
  const show = useGuide((s) => s.show);
  const ref = useRef<HTMLDialogElement>(null);
  const pageRef = useRef<HTMLElement>(null);
  const [find, setFind] = useState("");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    if (pageRef.current) pageRef.current.scrollTop = 0;
  }, [topicId]);

  const topics = searchGuide(find);
  const topic = topics.find((t) => t.id === topicId) ?? topics[0];

  return (
    <dialog ref={ref} className="dialog font-info-dialog guide-dialog" onClose={() => show(false)} aria-labelledby="guide-title">
      <h2 id="guide-title">User guide</h2>
      <input className="guide-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search the guide" aria-label="Search the guide" />
      <div className="fi-body">
        <nav className="fi-tabs" aria-label="Guide topics">
          {topics.map((t) => (
            <button type="button" key={t.id} className={t.id === topic?.id ? "on" : undefined} aria-current={t.id === topic?.id ? "page" : undefined} onClick={() => show(true, t.id)}>
              {t.title}
            </button>
          ))}
        </nav>
        <article ref={pageRef} className="fi-page guide-page">
          {topic ? (
            <>
              <h3>{topic.title}</h3>
              {parseGuide(topic.body).map((b, i) =>
                b.kind === "h" ? (
                  <h4 key={i}>{b.text}</h4>
                ) : b.kind === "p" ? (
                  <p key={i}><Line text={b.text} /></p>
                ) : (
                  <ul key={i}>{b.items.map((item, j) => <li key={j}><Line text={item} /></li>)}</ul>
                ),
              )}
            </>
          ) : (
            <p className="hint">No topic mentions “{find.trim()}”.</p>
          )}
        </article>
      </div>
      <div className="dialog-buttons">
        <button type="button" className="default" onClick={() => show(false)}>Close</button>
      </div>
    </dialog>
  );
}
