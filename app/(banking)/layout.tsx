
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { createClient } from "@/lib/supabase/server";

async function AuthenticatedBankingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();

  const supabase = await createClient();

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/login");
  }

  return <AppShell>{children}</AppShell>;
}

export default function BankingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <main className="content">
          <p>Verifying your session...</p>
        </main>
      }
    >
      <AuthenticatedBankingLayout>
        {children}
      </AuthenticatedBankingLayout>
    </Suspense>
  );
}
