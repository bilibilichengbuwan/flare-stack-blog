import { getLocale } from "@/paraglide/runtime";
import { aigcCopy } from "../aigc-copy";
import { LegalPage } from "./legal-page";

/** The AIGC usage policy: the copy for the reader's language. */
export function AigcPage() {
  return <LegalPage copy={aigcCopy(getLocale())} />;
}
