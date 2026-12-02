
"use client";

import {
  Building2,
  History,
  Home,
  Landmark,
  Search,
  Send,
  UserRound,
} from "lucide-react";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./logo";

const items = [
  { href: "/dashboard", label: "Home", Icon: Home },
  { href: "/banks", label: "My banks", Icon: Landmark },
  { href: "/transactions", label: "Transaction history", Icon: History },
  { href: "/transfer", label: "Payment transfer", Icon: Send },
  { href: "/connect-bank", label: "Connect bank", Icon: Building2 },
];

export function Sidebar() {
  const pathname = usePathname();

  const isProfileActive =
    pathname === "/profile" || pathname.startsWith("/profile/");

  return (
    <aside className="sidebar">
      <Logo />

      <label className="search">
        <Search size={18} />
        <input placeholder="Search" aria-label="Search" />
      </label>

      <nav>
        {items.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            className={
              pathname === href || pathname.startsWith(`${href}/`)
                ? "active"
                : ""
            }
          >
            <Icon size={20} />
            {label}
          </Link>
        ))}

        <Link
          href="/profile"
          className={isProfileActive ? "active" : ""}
        >
          <UserRound size={20} />
          Profile
        </Link>
      </nav>

      <div className="profile">
        <div className="profile-brand">
          <strong>Horizon</strong>
          <span>SECURE BANKING</span>
        </div>
      </div>
    </aside>
  );
}
