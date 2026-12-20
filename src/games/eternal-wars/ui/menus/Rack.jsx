// The weapon rack (UI agent), menu 'rack': Mayasura's forge with all six weapons. Snapshot `forge { weapons: [{ id, name, unlocked,
// equipped, price, playable? }], ashtadhatu }` (completed from the design data when keys are missing). Equip -> ctx.run.equip(id),
// Unlock -> ctx.run.unlock(id). Slice 1 plays the Khadga only: the others show their price and "Coming soon". Esc / B closes.
// Mayasura stands at the left; the panel holds six carved niches (painted weapons; locked ones are dark silhouettes with a price)
// and the chosen weapon large on a sunburst, with its Devanagari name and meaning, what it does, a speed / reach / weight feel and
// the action plate. Equipping stamps an "Equipped" seal; a price you cannot pay shakes and sounds 'error'.
import { useRef, useState } from "react";
import { Icon } from "../Icons.jsx";
import { Glyph } from "../Glyph.jsx";
import { ART, paletteVars } from "../art.js";
import { forgeView, fmtNum, weaponAction } from "../format.js";
import { useMenuInput } from "../useMenuInput.js";
import { ArtIcon, Divider, Frame, Pips, Plate } from "../kit/Kit.jsx";
import { Rays, Seal } from "../kit/Ornaments.jsx";
import { iconUrl } from "../kit/icons.js";
import { uiSound } from "../kit/sound.js";
import "./rack.css";

const STATE_LABEL = {
  equipped: "Equipped",
  equip: "Ready",
  unlock: "Locked",
  short: "Locked",
  soon: "Coming soon",
};
const FEEL = [
  ["speed", "Speed"],
  ["reach", "Reach"],
  ["weight", "Weight"],
];

function Price({ value }) {
  return (
    <span className="ew-price">
      <span className="ew-price-icon">
        <ArtIcon
          url={iconUrl("currency", "ashtadhatu")}
          fallback={<Icon name="ashtadhatu" size="100%" />}
        />
      </span>
      <b className="ew-num">{fmtNum(value)}</b>
    </span>
  );
}

function WeaponArt({ id, locked }) {
  return (
    <span className={`ew-weapon-art ${locked ? "is-locked" : ""}`}>
      <ArtIcon
        url={iconUrl("weapons", id)}
        fallback={<Icon name={id} size="100%" />}
      />
    </span>
  );
}

function ActionPlate({ w, act, ashtadhatu, onEquip, onUnlock, onShort }) {
  switch (act) {
    case "equipped":
      return (
        <Plate
          tone="quiet"
          className="ew-rack-act"
          disabled
          icon={<Icon name="check" size="1em" />}
        >
          Equipped
        </Plate>
      );
    case "equip":
      return (
        <Plate
          className="ew-rack-act"
          onClick={() => onEquip(w)}
          data-ui={`equip-${w.id}`}
          data-sound="none"
        >
          Equip the {w.name}
        </Plate>
      );
    case "unlock":
      return (
        <Plate
          className="ew-rack-act"
          onClick={() => onUnlock(w)}
          data-ui={`unlock-${w.id}`}
          data-sound="none"
        >
          Unlock for <Price value={w.price} />
        </Plate>
      );
    case "short":
      return (
        <Plate
          tone="quiet"
          className="ew-rack-act is-short"
          onClick={() => onShort(w)}
          data-ui={`short-${w.id}`}
          data-sound="error"
        >
          Needs <Price value={w.price} />
          <span className="ew-rack-more">
            ({fmtNum(Math.max(0, w.price - ashtadhatu))} more)
          </span>
        </Plate>
      );
    default:
      return (
        <Plate
          tone="quiet"
          className="ew-rack-act"
          disabled
          icon={<Icon name="lock" size="1em" />}
        >
          Coming soon
        </Plate>
      );
  }
}

export default function Rack({ game, snap, device }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const { weapons, ashtadhatu } = forgeView(snap);
  const [selId, setSel] = useState(
    () => (weapons.find((w) => w.equipped) || weapons[0]).id,
  );
  const [stamp, setStamp] = useState(null);
  const [shake, setShake] = useState(0);
  const sel = weapons.find((w) => w.id === selId) || weapons[0];
  const act = weaponAction(sel, ashtadhatu);
  const close = () => {
    if (ctx.state?.menu === "rack") ctx.closeMenu();
  };
  useMenuInput({
    game,
    menu: "rack",
    rootRef: root,
    onBack: close,
    onMove: (el) => {
      if (el.dataset.weapon) setSel(el.dataset.weapon);
    },
  });

  const equip = (w) => {
    ctx.run?.equip?.(w.id);
    ctx.emit?.("ui:equip", { id: w.id });
    uiSound(ctx, "reward", { el: `equip-${w.id}` });
    setStamp({ id: w.id, key: performance.now() });
  };
  const unlock = (w) => {
    const ok = ctx.run?.unlock?.(w.id);
    ctx.emit?.("ui:unlock", { id: w.id, ok: ok !== false });
    uiSound(ctx, ok === false ? "error" : "reward", { el: `unlock-${w.id}` });
  };
  const short = () => setShake((n) => n + 1);

  return (
    <div className="ew-menu ew-rack" ref={root} style={paletteVars("mayasura")}>
      <div className="ew-scrim" />
      <div className="ew-rack-wash" aria-hidden="true" />
      <img
        className="ew-rack-smith ew-anim"
        src={`${ART}/portraits/mayasura.webp`}
        alt=""
        draggable="false"
      />
      <Frame className="ew-rack-panel ew-anim" crest>
        <header className="ew-rack-head">
          <div className="ew-rack-titles">
            <p className="ew-kicker">Mayasura&apos;s forge</p>
            <h2 className="ew-h2 ew-gilded">The weapon rack</h2>
          </div>
          <div
            className="ew-rack-bank"
            title="Ashtadhatu, the sacred eight-metal alloy"
          >
            <span className="ew-rack-bank-icon">
              <ArtIcon
                url={iconUrl("currency", "ashtadhatu")}
                fallback={<Icon name="ashtadhatu" size="100%" />}
              />
            </span>
            <span>
              <b>{fmtNum(ashtadhatu)}</b> Ashtadhatu
            </span>
          </div>
          <Plate
            tone="quiet"
            size="sm"
            className="ew-close"
            onClick={close}
            data-ui="close"
            data-sound="back"
            glyph={
              device === "touch" ? (
                <Icon name="close" size="1em" />
              ) : (
                <Glyph action="back" device={device} />
              )
            }
          >
            Close
          </Plate>
        </header>
        <Divider className="ew-rack-div" />
        <div className="ew-rack-body">
          <div className="ew-rack-left">
            <div className="ew-rack-grid" role="listbox" aria-label="Weapons">
              {weapons.map((w, i) => {
                const a = weaponAction(w, ashtadhatu);
                const locked = !w.unlocked && !w.equipped;
                return (
                  <button
                    key={w.id}
                    type="button"
                    role="option"
                    aria-selected={w.id === sel.id}
                    className={`ew-wtile is-${a} ${w.id === sel.id ? "is-sel" : ""}`}
                    style={{ "--i": i }}
                    onFocus={() => setSel(w.id)}
                    onClick={() => setSel(w.id)}
                    data-autofocus={w.id === selId ? "" : undefined}
                    data-ui={`weapon-${w.id}`}
                    data-weapon={w.id}
                    data-sound="none"
                  >
                    <span className="ew-wtile-niche">
                      <WeaponArt id={w.id} locked={locked} />
                      {locked && (
                        <span className="ew-wtile-lock">
                          <Icon name="lock" size="100%" />
                        </span>
                      )}
                    </span>
                    <span className="ew-wtile-name">{w.name}</span>
                    <span className="ew-wtile-state">
                      {w.unlocked || w.equipped ? (
                        STATE_LABEL[a]
                      ) : (
                        <Price value={w.price} />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="ew-rack-quote">
              “Steel listens to the hand that strikes it true. Bring me
              Ashtadhatu, prince, and I will forge you more.”
              <b>Mayasura</b>
            </p>
          </div>
          <div className="ew-rack-detail" aria-live="polite" key={sel.id}>
            <div className="ew-rack-stage">
              <Rays className="ew-rack-rays" />
              <span
                className="ew-rack-big"
                key={stamp?.id === sel.id ? stamp.key : "idle"}
              >
                <WeaponArt
                  id={sel.id}
                  locked={!sel.unlocked && !sel.equipped}
                />
              </span>
              {sel.equipped && (
                <span
                  className="ew-rack-seal"
                  key={stamp?.id === sel.id ? `s${stamp.key}` : "seal"}
                >
                  <Seal>
                    <path className="ew-seal-check" d="M34 51 45 62 67 38" />
                  </Seal>
                </span>
              )}
            </div>
            <p className="ew-rack-deva" lang="sa">
              {sel.deva}
            </p>
            <h3 className="ew-rack-name">{sel.name}</h3>
            <p className="ew-rack-means">{sel.means}</p>
            <p className="ew-rack-what">{sel.what}</p>
            <ul className="ew-rack-facts">
              <li>{sel.plays}</li>
              <li>{sel.moves}</li>
            </ul>
            <dl className="ew-rack-feel">
              {FEEL.map(([k, label]) => (
                <div key={k}>
                  <dt>{label}</dt>
                  <dd>
                    <Pips
                      n={5}
                      on={sel.feel?.[k] || 0}
                      label={`${label} ${sel.feel?.[k] || 0} of 5`}
                    />
                  </dd>
                </div>
              ))}
            </dl>
            {!sel.playable && (
              <p className="ew-rack-soon">
                Mayasura is still forging this one.
              </p>
            )}
            <div
              className={`ew-rack-actrow ${shake ? "is-shake" : ""}`}
              key={`a${shake}`}
            >
              <ActionPlate
                w={sel}
                act={act}
                ashtadhatu={ashtadhatu}
                onEquip={equip}
                onUnlock={unlock}
                onShort={short}
              />
            </div>
          </div>
        </div>
      </Frame>
    </div>
  );
}
