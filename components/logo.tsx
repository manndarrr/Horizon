import { Landmark } from "lucide-react";
import Link from "next/link";
export function Logo() { return <Link href="/dashboard"
className="logo"
style={{
  display: "inline-flex",
  alignItems: "center",
  fontFamily: "Arial, Helvetica, sans-serif",
  fontSize: "30px",
  letterSpacing: "-1.2px",
  transform: "scaleY(0.95)",
  transformOrigin: "left center",
  fontWeight: 1000,
  color: "#172033",
  textDecoration: "none",
  lineHeight: 1,
}}><span><Landmark size={22} /></span>Horizon</Link>; }