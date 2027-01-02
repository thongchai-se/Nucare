import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { ImagePlus } from "lucide-react";

/** ปุ่มเลือกรูปที่เป็นภาษาไทยทุกเบราว์เซอร์ ปุ่มเดิมของเบราว์เซอร์ใช้ภาษาตามเครื่องผู้ใช้ รูปที่เลือกแสดงเป็นตัวอย่างในฟอร์มอยู่แล้ว */
export const ImageFileInput = forwardRef<HTMLInputElement, Omit<ComponentPropsWithoutRef<"input">, "type" | "className" | "accept"> & { label: string }>(
  function ImageFileInput({ label, disabled, ...props }, ref) {
    return (
      <label className={`flex min-h-11 w-fit items-center gap-2 rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#0057A8] ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-slate-50"}`}>
        <ImagePlus className="size-4" aria-hidden />เลือกรูป
        <input {...props} ref={ref} type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} disabled={disabled} className="sr-only" />
      </label>
    );
  },
);
