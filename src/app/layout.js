import "./globals.css";

export const metadata = {
  title: "IP Litigation Analytics",
  description:
    "US patent-litigation dashboard: CourtListener dockets + USPTO PTAB trials, from 2027-01-01, updated only on click.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
