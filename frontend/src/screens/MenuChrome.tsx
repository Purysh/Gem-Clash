// Shared menu furniture (menu v7, the owner's GPT screens): the player bar, gold page titles,
// and the modal panels that more than one tab opens.
import { useState, type ReactNode } from "react";
import { UiIcon } from "../icons";
import type { Me } from "../api";
import { Avatar } from "../heroes";
import { AvatarPicker } from "./AvatarPicker";
import { duelLink, getPrefs, setPref, shareLink } from "../telegram";

export type PanelId = "settings" | "training" | "duel" | "avatar";

const GOLD_RING = "linear-gradient(180deg,#ffe98a,#ff9d00)";

/** Top strip of every menu tab: who is playing and what they own. */
export function PlayerBar({ me, onSettings }: { me: Me; onSettings?: () => void }) {
  return (
    <header className="pbar7">
      <Avatar url={me.avatar} name={me.first_name} size={44} ring={GOLD_RING} className="round" />
      <div className="pb-name">
        <b>{me.first_name || "Гравець"}</b>
        <span title="Рівень акаунта">Рів. {me.level}</span>
      </div>
      <span className="pb-pill" title="Монети"><i className="ic-coin" />{me.coins}</span>
      <span className="pb-pill" title="Кристали"><i className="ic-gem" />{me.crystals}</span>
      {onSettings && (
        <button className="pb-gear" aria-label="Налаштування" onClick={onSettings}><UiIcon name="gear" size={24} /></button>
      )}
    </header>
  );
}

function Laurel({ flip }: { flip?: boolean }) {
  return (
    <svg className={`laurel7 ${flip ? "flip" : ""}`} viewBox="0 0 28 44" aria-hidden="true">
      <g fill="#ffc21a" stroke="#7a4300" strokeWidth="1.4" strokeLinejoin="round">
        {[0, 1, 2, 3, 4].map((i) => (
          <ellipse key={i} cx={19 - i * 1.2} cy={38 - i * 8} rx="7.5" ry="3.6" transform={`rotate(${-28 - i * 16} ${19 - i * 1.2} ${38 - i * 8})`} />
        ))}
      </g>
    </svg>
  );
}

/** Screen title: fat gold letters between two laurel sprigs. */
export function PageTitle({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <h1 className="title7">
      <Laurel />
      {icon}
      <span>{children}</span>
      <Laurel flip />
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
  onCreateInvite: () => void;
  onCancelInvite: () => void;
  onJoinInvite: (code: string) => void;
  onMeChanged: () => Promise<unknown>;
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
            <h3>Підтримка</h3>
            <p className="hint">Напишіть боту команду <b>/support</b>, щоб зв'язатися з командою гри. Питання щодо оплат: <b>/paysupport</b>. Правила: <b>/terms</b>. Ваш ID гравця: {me.id}</p>
          </>
        )}
        <button className="btn" onClick={onClose}>Закрити</button>
      </div>
    </div>
  );
}
