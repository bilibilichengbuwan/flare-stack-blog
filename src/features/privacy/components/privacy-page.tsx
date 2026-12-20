import { getLocale } from "@/paraglide/runtime";
import { privacyCopy } from "../privacy-copy";
import { LegalPage } from "./legal-page";

/** The privacy policy: the copy for the reader's language. */
export function PrivacyPage() {
  return <LegalPage copy={privacyCopy(getLocale())} />;
}
