import { useEffect, useState } from "react";
import { soundEngine } from "../audio/sound-engine";
import { Icon } from "./Icon";

/** A round paper button that turns the game's sounds on and off. */
export function SoundToggle({ className }: { className?: string }) {
  const [muted, setMuted] = useState(() => soundEngine.isMuted());

  useEffect(() => {
    return soundEngine.subscribe(() => {
      setMuted(soundEngine.isMuted());
    });
  }, []);

  const toggle = () => {
    soundEngine.toggleMute();
    setMuted(soundEngine.isMuted());
  };

  return (
    <button
      type="button"
      className={`sound-toggle${muted ? " is-muted" : ""}${className ? ` ${className}` : ""}`}
      onClick={toggle}
      // A fixed name with a pressed state reads as "Sound effects, toggle,
      // pressed/not pressed"; a label that flips as well read as a double negative.
      aria-label="Sound effects"
      aria-pressed={!muted}
      title={muted ? "Sound off" : "Sound on"}
    >
      <Icon name={muted ? "volumeOff" : "volume"} size={22} />
    </button>
  );
}
