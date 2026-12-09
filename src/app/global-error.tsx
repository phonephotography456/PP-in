"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/ErrorScreen";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en-IN">
      <body>
        <ErrorScreen error={error} />
      </body>
    </html>
  );
}
