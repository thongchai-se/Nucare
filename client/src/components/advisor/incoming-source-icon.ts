import { Bot, Flag, HeartHandshake, type LucideIcon } from "lucide-react";
import type { IncomingSource } from "@/lib/incoming-alerts";

export const SOURCE_ICON: Record<IncomingSource, LucideIcon> = { teacher: Flag, development: HeartHandshake, chat: Bot };
