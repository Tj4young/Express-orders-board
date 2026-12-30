"use client";

import Image from "next/image";
import Link from "next/link";

import { IconLock, IconSound } from "./icons";
import { useBoard } from "./BoardProvider";
import { useOffice } from "./OfficeProvider";
import { OfficeToggle } from "./OfficeToggle";

export type NavKey = "home" | "tempe" | "mesa" | "battle" | "wins" | "lost" | "iec" | "zip" | "interviews";

export function SiteHeader({ active }: { active: NavKey }) {
  const { unlocked, lock, openUnlock, soundOn, setSoundOn, online, loading } = useBoard();
  const { office } = useOffice();
  const glass = active === "home" || active === "tempe" || active === "mesa" || active === "battle" || active === "wins" || active === "lost" || active === "iec" || active === "zip" || active === "interviews";
  const links: { href: string; key: NavKey; label: string }[] = [
    { href: `/${office}`, key: office, label: "Board" },
    { href: "/battle", key: "battle", label: "Battle TV" },
    { href: "/wins", key: "wins", label: "Wins" },
    { href: "/lost", key: "lost", label: "Lost" },
    { href: `/${office}/zip`, key: "zip", label: "ZipRecruiter" },
    { href: `/${office}/interviews`, key: "interviews", label: "Interviews" },
    ...(office === "mesa" ? [{ href: "/iec", key: "iec" as const, label: "IEC" }] : []),
  ];

  return (
    <header className={`site-header${glass ? " is-glass" : ""}`}>
      <a className="skip" href="#content">
        Skip to the board
      </a>
      <div className="header-inner">
        <Link href={`/${office}`} className="wordmark">
          <Image
            src="/express-logo.png"
            alt="Express Employment Professionals"
            width={498}
            height={156}
            priority
          />
        </Link>
        <OfficeToggle />
        <nav className="nav" aria-label="Boards">
          {links.map((link) => (
            <Link key={link.key} href={link.href} aria-current={link.key === active ? "page" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="header-actions">
          <span className={online ? "live" : "live live-off"}>
            <span className="live-dot" />
            {loading ? "Loading" : online ? "Live" : "Reconnecting"}
          </span>
          <button
            className="btn btn-on-blue"
            type="button"
            aria-pressed={soundOn}
            onClick={() => setSoundOn(!soundOn)}
          >
            <IconSound on={soundOn} />
            {soundOn ? "Sound on" : "Sound off"}
          </button>
          {unlocked ? (
            <button className="btn btn-on-blue" type="button" onClick={lock}>
              <IconLock open />
              Lock
            </button>
          ) : (
            <button className="btn btn-on-blue" type="button" onClick={openUnlock} data-testid="unlock">
              <IconLock open={false} />
              Unlock
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
