import { getLocale } from "@/paraglide/runtime";
import { partnersCopy } from "../partners-copy";
import { LegalPage } from "./legal-page";

/** The partners page: way and 极云方程式, each with its own terms. */
export function PartnersPage() {
  return <LegalPage copy={partnersCopy(getLocale())} />;
}
