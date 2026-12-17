"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { isAdminNavItemActive, type AdminNavGroup } from "@/lib/admin/nav";

export function AdminNav({ groups }: { groups: AdminNavGroup[] }) {
  const pathname = usePathname() ?? "";

  return (
    <nav aria-label="Navigation du back-office" className="flex gap-1 lg:flex-col lg:gap-5">
      {groups.map((group) => (
        <div key={group.label} className="flex shrink-0 items-center gap-1 lg:block lg:space-y-1">
          <p className="hidden px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-sand/50 lg:block">
            {group.label}
          </p>
          {group.items.map((item) => {
            const active = isAdminNavItemActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`block whitespace-nowrap rounded-lg px-3 py-2 text-sm transition ${
                  active
                    ? "bg-sand font-semibold text-navy"
                    : "text-sand/85 hover:bg-sand/10 hover:text-sand"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
