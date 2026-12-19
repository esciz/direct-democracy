"use client";

import Link from "next/link";
import { Plus, X } from "lucide-react";
import { useRef } from "react";
import styles from "./civic-nav.module.css";

export type FloatingCreateAction = {
  href: string;
  label: string;
  description: string;
  group: string;
};

type FloatingCreateMenuClientProps = {
  actions: FloatingCreateAction[];
};

const GROUP_ORDER = ["Publish", "Organize", "Outreach"] as const;

export function FloatingCreateMenuClient({ actions }: FloatingCreateMenuClientProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const groupedActions = GROUP_ORDER.map((group) => ({
    group,
    actions: actions.filter((action) => action.group === group),
  })).filter((entry) => entry.actions.length > 0);

  return (
    <>
      <button className={styles.create} aria-label="Create" title="Create" aria-haspopup="dialog"
        aria-controls="global-create-menu" onClick={() => dialog.current?.showModal()}>
        <Plus aria-hidden size={20} />
      </button>
      <dialog ref={dialog} className={styles.popup + " " + styles.createMenu} id="global-create-menu"
        aria-labelledby="createTitle">
        <div className={styles.top}>
          <h2 id="createTitle">Create something new</h2>
          <button aria-label="Close" onClick={() => dialog.current?.close()}><X size={19} aria-hidden /></button>
        </div>
        {groupedActions.length ? groupedActions.map(group => (
          <section key={group.group}>
            <h3 className="dd-kicker">{group.group}</h3>
            {group.actions.map(action => (
              <Link href={action.href} key={action.href} prefetch={false} onClick={() => dialog.current?.close()}>
                {action.label}
                <small>{action.description}</small>
              </Link>
            ))}
          </section>
        )) : <p>No creation tools are available for your profile right now.</p>}
      </dialog>
    </>
  );
}
