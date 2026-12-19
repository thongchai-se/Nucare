/** รวมหมวดที่เผยแพร่และกรองรายการ โดยคงลำดับเดิมเมื่อเลือกหมวดหรือกลับไปทั้งหมด */
export function filterMediaCategory<T extends { tag: string | null }>(items: T[], choice: string) {
  const tags = new Set<string>();
  for (const item of items) {
    const tag = item.tag?.trim();
    if (tag) tags.add(tag);
  }
  const categories = [...tags].sort((a, b) => a.localeCompare(b, "th"));
  const selected = tags.has(choice) ? choice : "";
  const visible = selected ? items.filter(item => item.tag?.trim() === selected) : items;
  return { categories, selected, visible };
}

/** รวมหมวดในช่องที่กำลังแก้ไขและเก็บค่าปัจจุบันไว้แม้รายการยังโหลดไม่ครบ */
export function listEditableMediaCategories(
  items: readonly { slot: string; tag: string | null }[],
  slot: string,
  currentTag: string,
): string[] {
  const categories = new Set<string>();
  if (currentTag) categories.add(currentTag);
  for (const item of items) {
    if (item.slot === slot && item.tag) categories.add(item.tag);
  }
  return [...categories].sort((a, b) => a.localeCompare(b, "th"));
}

