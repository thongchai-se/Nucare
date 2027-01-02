"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { SurveyLinkDialog } from "@/components/student-development/survey-link-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import {
  describeLinkCondition, describeLinkRule, findLinkProblem, hasUrgentPath, layoutSurveyLinks, surveyShortName,
  type SurveyLink, type SurveyLinkMap, type SurveyLinkNode,
} from "@/lib/survey-links";
import { UI_BUTTON_PRIMARY, UI_CARD } from "@/lib/ui-classes";

const NODE_HEIGHT = 92;
const LABEL_HEIGHT = 72;
const ROW_GAP = 28;
const MIN_COLUMN = 136;
const MAX_COLUMN = 264;
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8] focus-visible:ring-offset-2";

const rowHeight = (layer: number) => (layer % 2 ? LABEL_HEIGHT : NODE_HEIGHT);
/** ขอบบนของชั้น ชั้นเลขคู่เป็นแบบสอบถาม ชั้นเลขคี่เป็นเงื่อนไข */
const rowTop = (layer: number) =>
  Math.ceil(layer / 2) * NODE_HEIGHT + Math.floor(layer / 2) * LABEL_HEIGHT + layer * ROW_GAP;

const entryText = ({ selfStart }: SurveyLinkNode, isStart: boolean): string | null =>
  selfStart ? "เริ่มเองได้" : isStart ? "เริ่มเมื่อเปิดรอบ" : null;

type Editing = { link?: SurveyLink; fromSurveyId?: string };

/** แผนผังว่าทำแบบใดแล้วไปแบบใดต่อ เงื่อนไขอยู่บนเส้นและกดแก้ได้ */
export function SurveyLinkMapView({ map, error, onReload, onChange }: {
  map: SurveyLinkMap | null;
  error: string;
  onReload: () => void;
  onChange: (map: SurveyLinkMap) => void;
}) {
  const { pushToast } = useDashboardToast();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  const ready = Boolean(map);

  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [ready]);

  const scroller = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => new Map(map?.surveys.map((survey) => [survey.id, survey])), [map]);
  const linkById = useMemo(() => new Map(map?.links.map((link) => [link.id, link])), [map]);
  const layout = useMemo(() => map ? layoutSurveyLinks(map.surveys.map(({ id }) => id), map.links) : null, [map]);
  const column = Math.min(MAX_COLUMN, Math.max(MIN_COLUMN, layout?.columns ? width / layout.columns : MAX_COLUMN));
  const startX = layout?.nodes.find(({ layer }) => layer === 0)?.x ?? 0;

  // แผนผังที่กว้างกว่าจอเปิดมาต้องเห็นแบบแรกก่อน
  useEffect(() => {
    if (width && scroller.current) scroller.current.scrollLeft = (startX + 0.5) * column - width / 2;
  }, [column, startX, width]);

  if (!map || !layout) {
    return error ? (
      <InlineAlert>{error} <button type="button" className="font-semibold underline" onClick={onReload}>ลองใหม่</button></InlineAlert>
    ) : <InlineLoader label="กำลังโหลดแผนผัง" />;
  }

  const canvas = { width: layout.columns * column, height: layout.layers ? rowTop(layout.layers - 1) + rowHeight(layout.layers - 1) : 0 };
  const centerX = (x: number) => (x + 0.5) * column;
  const onMap = new Set(layout.nodes.map(({ id }) => id));
  const starts = new Set(layout.nodes.filter(({ layer }) => layer === 0).map(({ id }) => id));
  const unlinked = map.surveys.filter(({ id, status }) => !onMap.has(id) && status !== "ARCHIVED");

  const problemOf = (link: SurveyLink) => findLinkProblem(link, byId.get(link.fromSurveyId)!, byId.get(link.toSurveyId)!);

  /** เส้นลงจากแบบต้นทาง ผ่านกลางป้ายเงื่อนไข แล้วเข้าแบบปลายทาง */
  const pathOf = (points: { x: number; layer: number }[]) => points.slice(1).reduce((path, point, index) => {
    const previous = points[index];
    const [x1, y1] = [centerX(previous.x), rowTop(previous.layer) + rowHeight(previous.layer)];
    const last = index === points.length - 2;
    const [x2, y2] = [centerX(point.x), rowTop(point.layer) - (last ? 7 : 0)];
    const middle = (y1 + y2) / 2;
    return `${path} C ${x1} ${middle} ${x2} ${middle} ${x2} ${y2}${last ? "" : ` V ${rowTop(point.layer) + rowHeight(point.layer)}`}`;
  }, `M ${centerX(points[0].x)} ${rowTop(points[0].layer) + rowHeight(points[0].layer)}`);

  return (
    <section aria-labelledby="survey-links-heading" className={`${UI_CARD} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="survey-links-heading" className="text-lg font-semibold text-slate-950">ทำแบบไหนแล้วไปแบบไหนต่อ</h2>
        <button type="button" onClick={() => setEditing({})} className={`${UI_BUTTON_PRIMARY} min-h-11`}>
          <Plus className="size-4 shrink-0" aria-hidden />เพิ่มเส้นโยง
        </button>
      </div>

      {layout.nodes.length ? (
        <div ref={scroller} data-tour="survey-link-map" className="mt-4 overflow-x-auto rounded-xl bg-slate-50 px-2 py-6 ring-1 ring-inset ring-slate-200 sm:px-5">
          <div ref={frame}>
            <div className="relative mx-auto" style={canvas}>
              <svg aria-hidden="true" width={canvas.width} height={canvas.height} className="absolute inset-0">
                <defs>
                  {(["idle", "active"] as const).map((state) => (
                    <marker key={state} id={`survey-link-arrow-${state}`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                      <path d="M 1 1 L 9 5 L 1 9 z" className={state === "active" ? "fill-[#0057A8]" : "fill-slate-500"} />
                    </marker>
                  ))}
                </defs>
                {[...layout.edges].sort((left, right) => Number(left.id === active) - Number(right.id === active)).map(({ id, points }) => (
                  <path key={id} d={pathOf(points)} fill="none" strokeWidth={id === active ? 3 : 2}
                    strokeDasharray={problemOf(linkById.get(id)!) ? "6 5" : undefined}
                    markerEnd={`url(#survey-link-arrow-${id === active ? "active" : "idle"})`}
                    stroke={id === active ? "#0057A8" : "#94a3b8"} />
                ))}
              </svg>

              <ul aria-label="แบบสอบถามในแผนผัง">
                {layout.nodes.map(({ id, x, layer }) => {
                  const survey = byId.get(id)!;
                  const short = surveyShortName(survey);
                  const entry = entryText(survey, starts.has(id));
                  return (
                    <li key={id} className="absolute flex flex-col justify-center rounded-xl border px-3 py-2 border-slate-300 bg-white shadow-[0_8px_20px_-16px_rgba(15,23,42,0.5)]"
                      style={{ left: centerX(x) - (column - 12) / 2, top: rowTop(layer), width: column - 12, height: NODE_HEIGHT }}>
                      <p title={survey.title} className={`pr-6 text-slate-950 ${short === survey.title
                        ? "line-clamp-2 break-words text-sm font-semibold leading-5" : "text-lg font-bold leading-6"}`}>{short}</p>
                      {short === survey.title ? null : <p title={survey.title} className="truncate text-xs leading-5 text-slate-700">{survey.title}</p>}
                      <p className="truncate text-xs leading-5 text-slate-600">
                        {survey.questionCount.toLocaleString("th-TH")} ข้อ{entry ? ` · ${entry}` : ""}
                      </p>
                      <button type="button" onClick={() => setEditing({ fromSurveyId: id })} aria-label={`โยงต่อจาก ${short}`} title="โยงไปแบบอื่น"
                        className={`absolute right-1 top-1 flex size-8 items-center justify-center rounded-full text-[#0057A8] hover:bg-blue-50 ${FOCUS}`}>
                        <Plus className="size-4" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>

              <ul aria-label="เงื่อนไขบนเส้นโยง">
                {layout.edges.map(({ id, label }) => {
                  const link = linkById.get(id)!;
                  const [from, to] = [byId.get(link.fromSurveyId)!, byId.get(link.toSurveyId)!];
                  const problem = problemOf(link);
                  return (
                    <li key={id} className="absolute flex items-center justify-center"
                      style={{ left: centerX(label.x) - column / 2 + 4, top: rowTop(label.layer), width: column - 8, height: LABEL_HEIGHT }}>
                      <button type="button" onClick={() => setEditing({ link })}
                        onPointerEnter={() => setActive(id)} onPointerLeave={() => setActive(null)} onFocus={() => setActive(id)} onBlur={() => setActive(null)}
                        aria-label={`แก้เส้นจาก ${surveyShortName(from)} ไป ${surveyShortName(to)}: ${describeLinkRule(link)}${problem ? ` ยังไม่ส่ง ${problem}` : ""}`}
                        className={`min-h-11 max-w-full rounded-2xl border px-2.5 py-1.5 text-center text-xs leading-[1.15rem] ui-press ${FOCUS} ${
                          problem ? "border-amber-700 bg-amber-50 text-amber-950" : active === id ? "border-[#0057A8] bg-blue-50 text-slate-900" : "border-slate-300 bg-white text-slate-900"}`}>
                        <span className="block font-semibold">{describeLinkCondition(link)}</span>
                        {hasUrgentPath(link) ? <span className="block text-red-700">หรือคิดทำร้ายตนเอง</span> : null}
                        {problem ? <span className="mt-0.5 flex items-center justify-center gap-1"><AlertTriangle className="size-3.5 shrink-0" aria-hidden />{problem}</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-slate-50 px-4 py-10 text-center text-sm text-slate-700">ยังไม่มีแบบสอบถามที่โยงกัน กดเพิ่มเส้นโยงเพื่อเริ่ม</p>
      )}

      {unlinked.length ? (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-slate-900">ยังไม่ได้โยง</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {unlinked.map((survey) => (
              <li key={survey.id} className="max-w-full">
                <button type="button" onClick={() => setEditing({ fromSurveyId: survey.id })} aria-label={`โยงต่อจาก ${survey.title}`}
                  className={`inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50 ${FOCUS}`}>
                  <span className="min-w-0 break-words">{survey.title}{survey.status === "DRAFT" ? <span className="text-slate-600"> (ฉบับร่าง)</span> : null}</span>
                  <Plus className="size-4 shrink-0 text-[#0057A8]" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {editing ? (
        <SurveyLinkDialog map={map} link={editing.link} fromSurveyId={editing.fromSurveyId} onClose={() => setEditing(null)}
          onSaved={(next, title) => { onChange(next); setEditing(null); setActive(null); pushToast({ title, tone: "success" }); }} />
      ) : null}
    </section>
  );
}
