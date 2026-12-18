import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomSnapshot } from "../../shared/protocol";
import { BlindBox } from "../components/BlindBox";
import { BrandHeader } from "../components/BrandHeader";

export interface PeelScreenProps {
  room: RoomSnapshot;
  youId: string;
  getServerNow: () => number;
  onPeeled: () => void;
}

export function PeelScreen({
  room,
  youId,
  getServerNow,
  onPeeled,
}: PeelScreenProps) {
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    room.deadline ? Math.max(0, room.deadline - getServerNow()) : 0,
  );
  const [localPeeled, setLocalPeeled] = useState<boolean>(false);
  const sentRef = useRef<boolean>(false);

  // Reset local peel state on new round
  useEffect(() => {
    sentRef.current = false;
    setLocalPeeled(false);
  }, [room.round]);

  useEffect(() => {
    if (!room.deadline) {
      setRemainingMs(0);
      return;
    }
    const update = () => {
      setRemainingMs(Math.max(0, (room.deadline ?? 0) - getServerNow()));
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [room.deadline, room.round, getServerNow]);

  const serverCountedYou = room.peeledIds.includes(youId);
  const alreadyPeeled = localPeeled || serverCountedYou;

  // If the tear was sent while the connection dropped, the server never saw it:
  // send it again with the next state, so the table is not left waiting.
  // Runs once per server state (not on every countdown tick).
  const onPeeledRef = useRef(onPeeled);
  onPeeledRef.current = onPeeled;
  useEffect(() => {
    if (localPeeled && !serverCountedYou) onPeeledRef.current();
  }, [room, localPeeled, serverCountedYou]);

  const handlePeel = useCallback(() => {
    if (sentRef.current) return;
    sentRef.current = true;
    setLocalPeeled(true);
    onPeeled();
  }, [onPeeled]);

  const isContender = room.contenders.includes(youId);
  const isRace = room.contenders.length > 1;
  const contenderNames = room.contenders
    .map((id) => room.players.find((p) => p.id === id)?.name ?? "Someone")
    .join(" and ");
  const sec = Math.max(0, Math.ceil(remainingMs / 1000));
  const price = `${room.topBid} ${room.topBid === 1 ? "ribbon" : "ribbons"}`;

  const unclaimed = room.contenders.length === 0;

  let title: string;
  let status: string;
  if (unclaimed) {
    title = "Nobody bid";
    status = "The raccoon is sneaking off with it…";
  } else if (isContender && isRace) {
    title = "Race! Tear it first";
    status = alreadyPeeled
      ? "Torn! Checking who was first…"
      : `Tied at ${room.topBid}. First to tear it open keeps it.`;
  } else if (isContender) {
    title = "It's yours. Tear it open";
    status = alreadyPeeled
      ? "Unboxed!"
      : room.topBid > 0
        ? `You won it for ${price}.`
        : "Nobody bid, so it landed on your shelf for free.";
  } else if (isRace) {
    title = "Tear race!";
    status = `${contenderNames} tied at ${room.topBid}. First to tear it keeps it.`;
  } else {
    // Who won stays secret until the bids turn over at the reveal.
    title = "The winner opens it";
    status = "Who bid the most? Watch the bids turn over.";
  }

  return (
    <div className="app-shell game-shell peel-shell">
      <BrandHeader
        right={
          <span className="brand-header__tools-end">
            <span className="round-pill">
              Box {room.round} of {room.totalRounds}
            </span>
            <span className="timer-pill">Opens in {sec}s</span>
          </span>
        }
      />

      <main className="screen-body peel-body">
        <h1 className="peel-title">{title}</h1>

        <BlindBox
          mode={isContender ? "peel" : "sealed"}
          inert={!isContender}
          seriesColor={room.boxClue?.seriesColor}
          seriesLabel={room.boxClue?.seriesLabel}
          postmark={room.postmark}
          clue={room.boxClue}
          peeled={alreadyPeeled}
          onPeelComplete={handlePeel}
        />

        <p className="peel-status" role="status" aria-live="polite">
          {status}
        </p>
      </main>
    </div>
  );
}

export default PeelScreen;
