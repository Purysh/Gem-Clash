import { useRef, useState } from "react";
import { api, type ApiError, type Me } from "../api";
import { Avatar } from "../heroes";
import { haptic } from "../telegram";

const ERR: Record<string, string> = {
  avatar_too_big: "Файл завеликий (до 3 МБ).",
  avatar_too_small: "Картинка замала: потрібно хоча б 64×64.",
  avatar_bad_format: "Це не схоже на картинку. Підійдуть JPG, PNG або WebP.",
  avatar_too_often: "Зачекайте пів хвилини перед новим завантаженням.",
  avatar_blocked: "Завантаження тимчасово вимкнене після скарг гравців.",
  avatar_no_tg_photo: "Фото з Telegram недоступне.",
};

/** Center-crop to a square and downscale on the device, so uploads stay small. */
async function toSquareJpeg(file: File, side = 512): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => bad(new Error("decode"));
      i.src = url;
    });
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const out = Math.min(side, s);
    const c = document.createElement("canvas");
    c.width = c.height = out;
    c.getContext("2d")!.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, out, out);
    return c.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function AvatarPicker({ me, tgPhoto, onChanged }: { me: Me; tgPhoto?: string | null; onChanged: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const kind = me.avatar_kind ?? "auto";
  const current = kind === "auto" ? (me.has_tg_photo ? "tg" : "hero") : kind;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      haptic("success");
      setMsg(ok);
      await onChanged();
    } catch (e) {
      haptic("error");
      setMsg(ERR[(e as ApiError).code] ?? "Не вдалося змінити аватарку.");
    } finally {
      setBusy(false);
    }
  }

  const options: { id: string; label: string; url: string | null }[] = [
    ...(me.has_tg_photo ? [{ id: "tg", label: "Фото Telegram", url: tgPhoto ?? me.tg_photo ?? null }] : []),
    { id: "hero", label: "Мій герой", url: null },
    ...(me.upload_url ? [{ id: "upload", label: "Своя картинка", url: me.upload_url }] : []),
  ];

  return (
    <>
      <h2>Аватарка</h2>
      <div className="ava-pick" role="radiogroup" aria-label="Аватарка">
        {options.map((o) => (
          <button key={o.id} role="radio" aria-checked={current === o.id} className={current === o.id ? "on" : ""}
            disabled={busy} onClick={() => run(() => api.setAvatarKind(o.id), "Готово!")}>
            <Avatar url={o.url} hero={me.selected_hero} size={64} />
            <span>{o.label}</span>
          </button>
        ))}
      </div>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (f.size > 15_000_000) return setMsg("Файл завеликий.");
          let data: string;
          try {
            data = await toSquareJpeg(f);
          } catch {
            return setMsg(ERR.avatar_bad_format);
          }
          await run(() => api.uploadAvatar(data), "Аватарку оновлено!");
        }} />
      <button className="btn primary" disabled={busy} onClick={() => file.current?.click()}>
        {busy ? "Зберігаю…" : "📷 Завантажити фото"}
      </button>
      {msg && <p className="ava-msg">{msg}</p>}
      <p className="hint">Аватарку бачать суперники в бою, а ваш герой показується поруч маленьким значком. Образливі картинки знімаються після скарг гравців.</p>
    </>
  );
}
