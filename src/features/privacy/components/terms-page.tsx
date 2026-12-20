import { getLocale } from "@/paraglide/runtime";
import { termsCopy } from "../terms-copy";
import { LegalPage } from "./legal-page";

/** The terms of service: the copy for the reader's language. */
export function TermsPage() {
  return <LegalPage copy={termsCopy(getLocale())} />;
}
