import { useId, type MouseEventHandler, type Ref } from "react";
import Image from "next/image";
import Link from "next/link";
import styles from "./consultation-image-choice.module.css";

type ConsultationImageChoiceProps = {
  title: string;
  description: string;
  image: string;
  imagePosition?: string;
  overview?: boolean;
  portrait?: boolean;
} & (
  | { href: string; onClick?: never; disabled?: never; buttonRef?: never }
  | { href?: never; onClick?: MouseEventHandler<HTMLButtonElement>; disabled?: boolean; buttonRef?: Ref<HTMLButtonElement> }
);

export function ConsultationImageChoice({
  title, description, image, imagePosition, overview, portrait, href, onClick, disabled, buttonRef,
}: ConsultationImageChoiceProps) {
  const labelId = useId();
  const descriptionId = useId();
  const className = `${styles.choice} ${overview ? styles.overview : ""} ${portrait ? styles.portrait : ""}`;
  const content = (
    <>
      <span className={styles.photo}>
        <Image src={image} alt="" fill
          sizes={overview ? "(min-width: 1360px) 410px, (min-width: 768px) 31vw, 95vw" : "(min-width: 1360px) 630px, 48vw"}
          className={`${styles.image} object-cover`} style={imagePosition ? { objectPosition: imagePosition } : undefined} />
      </span>
      <span className={styles.caption}>
        <span id={labelId} className={`${styles.title} font-display`}>{title}</span>
        <span id={descriptionId} className={styles.description}>{description}</span>
      </span>
    </>
  );

  return href ? (
    <Link href={href} className={className} aria-labelledby={labelId} aria-describedby={descriptionId}>
      {content}
    </Link>
  ) : (
    <button type="button" ref={buttonRef} onClick={onClick} disabled={disabled} className={className}
      aria-labelledby={labelId} aria-describedby={descriptionId} aria-haspopup={onClick ? "dialog" : undefined}>
      {content}
    </button>
  );
}
