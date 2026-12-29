import type { Metadata } from "next";
import AdminUpdateFooter from "./components/AdminUpdateFooter";
import WorkspaceTheme from "./components/WorkspaceTheme";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "Fixing IT Compass",
    template: "%s · Fixing IT",
  },
  description: "The relationship, sales and marketing workspace for Fixing IT.",
  applicationName: "Fixing IT Compass",
  openGraph: {
    type: "website",
    title: "Fixing IT Compass",
    description: "Customer records, sales and marketing for Fixing IT.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Fixing IT Compass" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Fixing IT Compass",
    description: "Customer records, sales and marketing for Fixing IT.",
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <WorkspaceTheme>
          {children}
          <AdminUpdateFooter />
        </WorkspaceTheme>
      </body>
    </html>
  );
}
