"use client";

import Link from "next/link";
import { ArrowRight, ChevronDown, Play, Scale, Video } from "lucide-react";
import { useRef, useState } from "react";

import type { Clip, Round } from "@/lib/debates/video/rounds";
import styles from "./home-debates.module.css";

const sides = ["a", "b"] as const;
const demoTitles: Record<string, string> = { school: "Teacher retention", homes: "Renter support" };

function ArgumentVideo({ clip, onPlay }: { clip: Clip; onPlay: (video: HTMLVideoElement) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(!clip.poster);
  const [failed, setFailed] = useState(false);

  function start() {
    const player = video.current;
    if (!player) return;
    setStarted(true);
    player.focus();
    player.play().catch(error => {
      if (error.name !== "AbortError") setFailed(true);
    });
  }

  return (
    <div className={styles.clip}>
      {failed ? (
        <span role="status">Video unavailable. Read the transcript below.</span>
      ) : (
        <>
          <video
            ref={video}
            src={clip.src}
            poster={clip.poster}
            aria-label={clip.speaker + "’s argument"}
            preload={clip.poster ? "none" : "metadata"}
            playsInline
            controls={started}
            tabIndex={started ? 0 : -1}
            onPlay={event => onPlay(event.currentTarget)}
            onError={() => setFailed(true)}
          />
          {!started && (
            <button type="button" onClick={start} aria-label={"Play " + clip.speaker + "’s argument"}>
              <span>
                <Play size={13} fill="currentColor" aria-hidden="true" />
                {clip.seconds ? Math.floor(clip.seconds / 60) + ":" + String(clip.seconds % 60).padStart(2, "0") : "Play"}
              </span>
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function HomeDebatePlayer({ rounds }: { rounds: Round[] }) {
  const [selected, setSelected] = useState<string>();
  const playing = useRef<HTMLVideoElement | null>(null);
  const round = rounds.find(item => item.id === selected) ?? rounds[0];
  if (!round) return null;

  const topics = rounds.filter((item, index) => rounds.findIndex(r => r.topic === item.topic) === index);
  const stages = rounds.filter(item => item.topic === round.topic).sort((a, b) => a.number - b.number);
  const complete = !!round.clips.a && !!round.clips.b;
  const heading = round.sample ? demoTitles[round.topic] ?? round.question : round.question;

  function switchRound(id: string) {
    playing.current?.pause();
    playing.current = null;
    setSelected(id);
  }

  function play(video: HTMLVideoElement) {
    if (playing.current !== video) playing.current?.pause();
    playing.current = video;
  }

  return (
    <section id="debate" aria-label="Video debate" className={styles.card}>
      <div className={styles.row}>
        <span className={styles.eyebrow}>
          <Video size={17} aria-hidden="true" />
          Video debate{round.sample && " · AI demo"}
        </span>
        <label className={styles.topics}>
          Topics <ChevronDown size={16} aria-hidden="true" />
          <select
            aria-label="Debate topic"
            value={round.topic}
            onChange={event => {
              const topic = topics.find(item => item.topic === event.target.value);
              if (topic) switchRound(topic.id);
            }}
          >
            {topics.map(item => (
              <option key={item.topic} value={item.topic}>
                {item.question}{item.sample && " · AI demo"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.row}>
        <h2 aria-live="polite">{heading}</h2>
        {stages.length > 1 && (
          <div className={styles.stages} role="group" aria-label="Debate round">
            {stages.map(item => (
              <button key={item.id} type="button" aria-pressed={round.id === item.id} onClick={() => switchRound(item.id)}>
                {item.number === 1 ? "Opening" : item.number === 2 ? "Rebuttal" : "Round " + item.number}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={styles.pair} key={round.id}>
        {sides.map(side => {
          const clip = round.clips[side];
          return (
            <figure key={side}>
              {clip ? <ArgumentVideo clip={clip} onPlay={play} /> : <div className={styles.clip}>Awaiting a response</div>}
              <figcaption>
                <strong>{clip?.speaker ?? "Open side"}</strong>
                {round.labels[side]}
              </figcaption>
            </figure>
          );
        })}
      </div>
      <details>
        <summary>{complete ? "Read both arguments" : "Read the transcript"}</summary>
        {heading !== round.question && <p><strong>{round.question}</strong></p>}
        {sides.map(side => {
          const clip = round.clips[side];
          return clip && (
            <p key={side}>
              <strong>{clip.speaker}</strong> {clip.transcript}{" "}
              {clip.source && <a href={clip.source} target="_blank" rel="noreferrer nofollow ugc">Source ↗</a>}
            </p>
          );
        })}
      </details>
      <div className={styles.links}>
        <Link href={"/debates?round=" + encodeURIComponent(round.id)} prefetch={false}>
          {complete ? "Compare arguments" : "Join the debate"} <Scale size={17} aria-hidden="true" />
        </Link>
        <Link href="/debates" prefetch={false}>All debates <ArrowRight size={17} aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
