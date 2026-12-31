import type { ReportTable as ReportTableData } from "@/lib/report-export";

/** ตารางตัวเลขของรายงาน คอลัมน์แรกอยู่กับที่เมื่อเลื่อนดูด้านข้างบนจอแคบ */
export function ReportTable({ table }: { table: ReportTableData }) {
  return (
    <section>
      <h4 className="mb-2 text-sm font-semibold text-slate-800">{table.title}</h4>
      <div
        role="region" aria-label={table.title} tabIndex={0}
        className="overflow-x-auto rounded-xl border border-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0057A8]"
      >
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {table.columns.map((column, index) => (
                <th
                  key={column} scope="col"
                  className={`px-3 py-3 align-bottom font-medium ${index === 0 ? "sticky left-0 bg-slate-50 pl-4 text-left whitespace-nowrap" : "min-w-[4.75rem] text-right"}`}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {table.rows.map((row) => {
              const isTotal = row[0] === "รวม";
              return (
                <tr key={String(row[0])} className={isTotal ? "font-semibold text-slate-950" : undefined}>
                  {row.map((cell, index) => index === 0 ? (
                    <th key={table.columns[index]} scope="row" className={`sticky left-0 bg-white min-w-28 max-w-48 py-2.5 pl-4 pr-3 text-left [overflow-wrap:anywhere] sm:max-w-72 ${isTotal ? "font-semibold" : "font-medium"}`}>
                      {cell}
                    </th>
                  ) : (
                    <td key={table.columns[index]} className={`px-3 py-2.5 text-right tabular-nums ${cell === 0 ? "text-slate-600" : ""}`}>
                      {typeof cell === "number" ? cell.toLocaleString("th-TH") : cell}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
