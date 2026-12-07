import PortalAdminLink from "@/components/PortalAdminLink";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PortalAdminLink />
      {children}
    </>
  );
}
