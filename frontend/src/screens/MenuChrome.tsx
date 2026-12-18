// Shared menu furniture (menu v7, the owner's GPT screens): the player bar, gold page titles,
// and the modal panels that more than one tab opens.
import { useEffect, useState, type ReactNode } from "react";
import { api, type Invites, type Me } from "../api";
import { AvatarPicker } from "./AvatarPicker";
import { FLAGS, Flag, countryName } from "../flags";
import { appLink, duelLink, getPrefs, haptic, openOutside, setPref, shareLink, systemShare } from "../telegram";

export type PanelId = "settings" | "training" | "duel" | "avatar" | "invite";


const BASE = import.meta.env.BASE_URL ?? "/";
/** A painted menu picture cut from the owner's GPT screens (public/ui). */
export const ui = (name: string) => `${BASE}ui/${name}.webp?v=${__BUILD__}`;

/** The player's round picture in a gold ring; the painted boy stands in until there is a photo. */
export function Ava8({ me }: { me: Me }) {
  const [broken, setBroken] = useState(false);
  const src = me.avatar && !broken ? me.avatar : ui("ava");
  return <span className="pava8"><img src={src} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken(true)} /></span>;
}

/** Top strip of every menu tab: who is playing and what they own. */
export function PlayerBar({ me }: { me: Me }) {
  return (
    <header className="pbar8">
      <Ava8 me={me} />
      <div className="pb8-name"><Flag cc={me.country} size={12} /><b className="ts">{me.first_name || "Гравець"}</b></div>
      <span className="pb8-lvl ts" title="Рівень акаунта">Рів. {me.level}</span>
      <span className="pb8-pill coin ts" title="Монети"><img src={ui("coin2")} alt="" />{me.coins}</span>
      <span className="pb8-pill gem ts" title="Кристали"><img src={ui("gem2")} alt="" />{me.crystals}</span>
    </header>
  );
}

/** Screen title: the painted gold plate from the picture. `w` is its width on the 1024 px picture. */
export function PageTitle({ art, w, children }: { art: string; w: number; children: ReactNode }) {
  return (
    <h1 className="title8" style={{ width: `calc(${w} * var(--u))` }} aria-label={String(children)}>
      <img src={ui(art)} alt="" draggable={false} />
    </h1>
  );
}

const DIFFS = [
  { id: "easy", label: "Легкий" },
  { id: "normal", label: "Звичайний" },
  { id: "hard", label: "Складний" },
];

/** The modal panels of the menu: bot training, friend duel, avatar, settings (with support). */
export function MenuPanel(props: {
  panel: PanelId;
  me: Me;
  invite: string | null;
  onClose: () => void;
  onTraining: (difficulty: string) => void;
  onQuick: () => void;
  onCreateInvite: () => void;
  onCancelInvite: () => void;
  onJoinInvite: (code: string) => void;
  onMeChanged: () => Promise<unknown>;
  onOpenDuel: () => void;
}) {
  const { panel, me, invite, onClose } = props;
  const [diff, setDiff] = useState(localStorage.getItem("ma.diff") ?? "normal");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [prefs, setPrefsState] = useState(getPrefs());
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {panel === "training" ? (
          <>
            <h2>Тренування з ботом</h2>
            <div className="seg" role="radiogroup" aria-label="Складність бота">
              {DIFFS.map((d) => (
                <button key={d.id} role="radio" aria-checked={diff === d.id} className={diff === d.id ? "on" : ""}
                  onClick={() => { setDiff(d.id); localStorage.setItem("ma.diff", d.id); }}>
                  {d.label}
                </button>
              ))}
            </div>
            <p className="hint">Суперник у тренуванні завжди позначений як бот. За тренування нараховується лише досвід.</p>
            <button className="btn primary" onClick={() => { onClose(); props.onTraining(diff); }}>Почати тренування</button>
            <button className="btn" onClick={() => { onClose(); props.onQuick(); }}>Швидкий бій з гравцем (без трофеїв)</button>
          </>
        ) : panel === "duel" ? (
          <>
            <h2>Дуель з другом</h2>
            {invite ? (
              <>
                <p>Код запрошення (діє 10 хвилин, одноразовий):</p>
                <div className="invite-code">{invite}</div>
                <div className="row">
                  {duelLink(invite) && (
                    <button className="btn primary" onClick={() => shareLink(duelLink(invite)!, "Зіграймо дуель у Gem Clash!")}>
                      Надіслати в Telegram
                    </button>
                  )}
                  <button className="btn" onClick={async () => {
                    await navigator.clipboard?.writeText(duelLink(invite) ?? invite).catch(() => undefined);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  }}>
                    {copied ? "Скопійовано" : "Копіювати"}
                  </button>
                </div>
                <p className="hint">Матч почнеться, щойно друг прийме запрошення. Не закривайте гру.</p>
                <button className="link" onClick={props.onCancelInvite}>Створити інше</button>
              </>
            ) : (
              <button className="btn primary" onClick={props.onCreateInvite}>Створити запрошення</button>
            )}
            <div className="divider">або</div>
            <div className="row">
              <input className="code-input" placeholder="Код друга" value={code} maxLength={32}
                onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} />
              <button className="btn" disabled={!code} onClick={() => props.onJoinInvite(code)}>Приєднатися</button>
            </div>
            <p className="hint">Дружні матчі не впливають на рейтинг і дають лише досвід.</p>
          </>
        ) : panel === "invite" ? (
          <InvitePanel onDuel={props.onOpenDuel} />
        ) : panel === "avatar" ? (
          <AvatarPicker me={me} onChanged={props.onMeChanged} />
        ) : (
          <>
            <h2>Налаштування</h2>
            {(["sound", "haptics", "effects"] as const).map((k) => (
              <label key={k} className="toggle">
                <span>{k === "sound" ? "Звук" : k === "haptics" ? "Вібрація" : "Повні анімації"}</span>
                <input type="checkbox" checked={prefs[k]}
                  onChange={(e) => { setPref(k, e.target.checked); setPrefsState(getPrefs()); }} />
              </label>
            ))}
            <p className="hint">Без повних анімацій гра вмикає економний режим ефектів для слабких телефонів. Він також вмикається сам, якщо телефон не тягне.</p>
            <label className="toggle">
              <span>Країна <Flag cc={me.country} size={14} /></span>
              <select className="sel9" value={me.country ?? ""} onChange={async (e) => {
                await api.prefs({ country: e.target.value }).catch(() => undefined);
                await props.onMeChanged();
              }}>
                <option value="">—</option>
                {[...FLAGS].sort((a, b) => countryName(a).localeCompare(countryName(b))).map((cc) =>
                  <option key={cc} value={cc}>{countryName(cc)}</option>)}
              </select>
            </label>
            <h3>Підтримка</h3>
            <p className="hint">Напишіть боту команду <b>/support</b>, щоб зв'язатися з командою гри. Питання щодо оплат: <b>/paysupport</b>. Правила: <b>/terms</b>. Ваш ID гравця: {me.id}</p>
          </>
        )}
        <button className="btn" onClick={onClose}>Закрити</button>
      </div>
    </div>
  );
}

const INVITE_TEXT = "Го зі мною в GEM CLASH! Фруктові дуелі 1 на 1. За моїм посиланням отримаєш подарунок:";

function Gift({ r }: { r: Record<string, number> }) {
  return (
    <span className="inv9-gift">
      {r.coins ? <span><img src={ui("coin2")} alt="монети" />{r.coins}</span> : null}
      {r.crystals ? <span><img src={ui("gem2")} alt="кристали" />{r.crystals}</span> : null}
    </span>
  );
}

/** Invite friends: one personal link, Telegram first, then any messenger the phone has. */
function InvitePanel({ onDuel }: { onDuel: () => void }) {
  const [inv, setInv] = useState<Invites | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => { api.invites().then(setInv, () => setFailed(true)); }, []);
  if (!inv) return <><h2>Запросити друзів</h2><p className="hint">{failed ? "Не вдалося завантажити. Спробуйте ще раз." : "Завантаження…"}</p></>;
  const link = appLink(inv.code);
  const full = `${INVITE_TEXT} ${link}`;
  const left = Math.max(0, inv.limit - inv.rewarded);
  return (
    <div className="inv9">
      <h2>Запросити друзів</h2>
      <div className="inv9-row">
        <div className="inv9-card"><b>Тобі</b><Gift r={inv.reward_inviter} /><small>за кожного друга</small></div>
        <div className="inv9-card"><b>Другу</b><Gift r={inv.reward_friend} /><small>подарунок на старт</small></div>
      </div>
      <p className="hint">Подарунки приходять, коли друг зіграє свій перший бій.</p>
      <button className="btn primary inv9-tg" onClick={() => { haptic("tap"); shareLink(link, INVITE_TEXT); }}>Надіслати в Telegram</button>
      <div className="row">
        <button className="btn" onClick={async () => {
          haptic("tap");
          if (!(await systemShare(link, INVITE_TEXT))) setMore((m) => !m);
        }}>Інші месенджери</button>
        <button className="btn" onClick={async () => {
          haptic("tap");
          await navigator.clipboard?.writeText(full).catch(() => undefined);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}>{copied ? "Скопійовано" : "Копіювати"}</button>
      </div>
      {more && (
        <div className="row inv9-more">
          <button className="btn" onClick={() => openOutside(`https://wa.me/?text=${encodeURIComponent(full)}`)}>WhatsApp</button>
          <button className="btn" onClick={() => openOutside(`viber://forward?text=${encodeURIComponent(full)}`)}>Viber</button>
        </div>
      )}
      <div className="inv9-link" onClick={(e) => { const r = document.createRange(); r.selectNodeContents(e.currentTarget); getSelection()?.removeAllRanges(); getSelection()?.addRange(r); }}>{link}</div>
      <p className="inv9-stat">Прийшли за посиланням: <b>{inv.joined}</b> · отримано подарунків: <b>{inv.rewarded}</b>{left === 0 ? " (ліміт)" : ""}</p>
      <button className="link" onClick={onDuel}>Зіграти дуель з другом зараз</button>
    </div>
  );
}
