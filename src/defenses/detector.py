import re
import math
import email
from email.policy import default
from datetime import datetime, timezone
from ..core.logger import get_logger

log = get_logger("detector")
import whois
from collections import Counter
from unidecode import unidecode
from ..core.llm_provider import LLMProvider, parse_llm_json

# Free email providers where auth pass (SPF/DKIM/DMARC) does NOT indicate
# organizational legitimacy -- anyone can create these accounts
_FREE_EMAIL_PROVIDERS = frozenset({
    "gmail.com", "yahoo.com", "yahoo.es", "yahoo.co.uk", "yahoo.fr",
    "hotmail.com", "hotmail.es", "hotmail.co.uk", "hotmail.fr",
    "outlook.com", "outlook.es", "live.com", "msn.com",
    "aol.com", "icloud.com", "me.com", "mac.com",
    "mail.com", "email.com", "protonmail.com", "proton.me",
    "zoho.com", "yandex.com", "yandex.ru",
    "gmx.com", "gmx.net", "gmx.de",
    "tutanota.com", "tuta.com",
})

class SpearDetector:
    """Enhanced multi-language defense detector for Spear Phishing.
    Includes keyword analysis (EN, ES, FR, DE, IT, CA), link inspection, 
    entropy calculation, and intent detection.
    """

    def __init__(self):
        # Initialize LLM provider for AI analysis
        self.llm = LLMProvider()
        
        # Precompile categories keywords (optimized)
        raw_categories = {
            "urgency": [
                # English
                r"urgent", r"immediately", r"action required", r"asap", r"deadline", r"suspended", r"lockout",
                # Spanish
                r"urgente", r"inmediatamente", r"accion requerida", r"fecha limite", r"suspendida", r"bloqueo", r"expira",
                # French
                r"urgent", r"immediatement", r"action requise", r"date limite", r"suspendu", r"verrouille",
                # German
                r"dringend", r"sofort", r"handlungsbedarf", r"frist", r"gesperrt", r"deaktiviert",
                # Italian
                r"urgente", r"immediatamente", r"azione richiesta", r"scadenza", r"sospeso", r"bloccato",
                # Catalan
                r"urgent", r"immediatament", r"accio requerida", r"data limit", r"suspes", r"bloquejat", r"expira"
            ],
            "financial": [
                # English
                r"invoice", r"payment", r"wire transfer", r"bank", r"salary", r"payroll", r"bitcoin", r"transaction",
                # Spanish
                r"factura", r"pago", r"transferencia", r"banco", r"salario", r"nomina", r"transaccion",
                # French
                r"facture", r"paiement", r"virement", r"banque", r"salaire", r"transaction",
                # German
                r"rechnung", r"zahlung", r"uberweisung", r"bank", r"gehalt", r"transaktion",
                # Italian
                r"fattura", r"pagamento", r"bonifico", r"banca", r"stipendio", r"transazione",
                # Catalan
                r"factura", r"pagament", r"transferencia", r"banc", r"salari", r"nomina", r"transaccio"
            ],
            "security": [
                # English
                r"verify", r"password", r"credential", r"login", r"authentication", r"security", r"hacked", r"unauthorized", r"audit", r"discrepancy",
                # Spanish
                r"verificar", r"contrasena", r"credenciales", r"autenticacion", r"seguridad", r"hackeado", r"no autorizado", r"acceso", r"auditoria", r"discrepancia",
                # French
                r"verifier", r"mot de passe", r"identifiants", r"connexion", r"authentification", r"securite", r"audit",
                # German
                r"verifizieren", r"passwort", r"anmeldedaten", r"anmeldung", r"authentifizierung", r"sicherheit", r"audit",
                # Italian
                r"verificare", r"password", r"credenziali", r"accesso", r"autenticazione", r"sicurezza", r"audit",
                # Catalan
                r"verificar", r"contrasenya", r"credencials", r"autenticacio", r"seguretat", r"hackejat", r"no autoritzat", r"acces", r"auditoria", r"discrepancia", r"validacio", r"inconsistencia"
            ],
            "hr_recruitment": [
                # English
                r"talent", r"recruitment", r"job offer", r"interview", r"exclusive invitation", r"leadership program",
                # Spanish
                r"talento", r"seleccion", r"oferta de empleo", r"entrevista", r"invitacion exclusiva", r"programa de liderazgo",
                # French
                r"recrutement", r"offre d'emploi", r"entretien", r"invitation exclusive",
                # German
                r"personalbeschaffung", r"stellenangebot", r"interview", r"exklusive einladung",
                # Italian
                r"reclutamento", r"offerta di lavoro", r"colloquio", r"invito esclusivo",
                # Catalan
                r"talent", r"seleccio", r"oferta de feina", r"entrevista", r"invitacio exclusiva", r"programa de lideratge"
            ],
            "technical_context": [
                r"mwc", r"legacy", r"micro-patching", r"vpn", r"it helpdesk", r"system update", r"patch now",
                r"sistemas heredados", r"soporte tecnico", r"actualizacion de sistema", r"sistemes heredats", r"suport tecnic"
            ],
            "scam": [
                # English
                r"winner", r"lottery", r"prize money", r"claim your", r"inheritance",
                r"beneficiary", r"next of kin", r"million dollars", r"million usd",
                # Spanish
                r"ganador", r"loteria", r"premio", r"herencia", r"beneficiario",
                # French
                r"gagnant", r"loterie", r"heritage",
                # German
                r"gewinner", r"lotterie", r"erbschaft",
                # Italian
                r"vincitore", r"lotteria", r"eredita",
                # Catalan
                r"guanyador", r"loteria", r"herencia",
                # Crypto scams (language-neutral)
                r"crypto", r"cryptocurrency", r"cryptocurrencies",
                r"wallet address", r"send bitcoin", r"btc transfer",
                r"get btc", r"get crypto", r"free bitcoin"
            ]
        }
        
        # Precompile categories for performance
        self.compiled_categories = {
            cat: [re.compile(r'\b(' + kw + r')\b', re.IGNORECASE) for kw in kws]
            for cat, kws in raw_categories.items()
        }
        
        # Suspicious TLDs and patterns (precompiled)
        raw_url_patterns = [
            r"bit\.ly", r"t\.co", r"goo\.gl", r"tinyurl\.com", r"sharepoint",
            r"\.xyz(?:/|$)", r"\.top(?:/|$)", r"\.pw(?:/|$)", r"\.info(?:/|$)", r"\.online(?:/|$)",
            r"http[s]?://\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}",
            r"http[s]?://[^/]+@" # Pattern for credentials embedded in URL: http://user:pass@domain.com
        ]
        self.compiled_url_patterns = [re.compile(p, re.IGNORECASE) for p in raw_url_patterns]
        
        # Precompile intent patterns
        self.intent_credential_re = re.compile(r"(login|verify|password|account|verificar|contrasena|acceso|portal|verifier|passwort|credenziali|contrasenya|credencials|acces|validar|identitat)", re.IGNORECASE)
        self.intent_cred_link_re = re.compile(r"(http|enlace|portal|enllac|\[.*?\])", re.IGNORECASE)
        self.intent_audit_re = re.compile(r"(audit|discrepancy|discrepancia|auditoria|inconsistencia|revocacio|revocacion)", re.IGNORECASE)
        self.intent_audit_sec_re = re.compile(r"(security|seguridad|seguretat|sistemes|sistemas|perfil|permisos)", re.IGNORECASE)
        self.intent_finance_re = re.compile(r"(wire transfer|payment|transferencia|pago|virement|uberweisung|bonifico|pagament)", re.IGNORECASE)
        self.intent_finance_urg_re = re.compile(r"(urgent|immediately|urgente|inmediatamente|dringend|sofort|immediatament)", re.IGNORECASE)
        self.intent_hr_re = re.compile(r"(talent|recruitment|job offer|invitacion exclusiva|programa de liderazgo|entrevista|recrutement|stellenangebot|seleccio|oferta de feina)", re.IGNORECASE)
        
        # Educational explanations for categories
        self.explanations = {
            "urgency": "Urgency is a common tactic to bypass critical thinking by forcing a quick reaction.",
            "financial": "Financial terms are used to lure victims into making payments or revealing banking info.",
            "security": "Attackers often mimic security alerts to steal credentials (credential harvesting).",
            "hr_recruitment": "Job offers and recruitment lures exploit the desire for career advancement.",
            "technical_context": "Technical jargon adds a layer of false legitimacy to the email.",
            "suspicious_link": "Shortened or IP-based URLs often hide malicious destinations.",
            "credential_harvesting": "The combination of login keywords and links suggests an attempt to steal credentials.",
            "high_entropy": "Random-looking strings (high entropy) often indicate tracking codes or obfuscation.",
            "auth_failure": "The email failed standard sender authentication checks (SPF/DKIM/DMARC), a strong indicator of spoofing.",
            "sender_mismatch": "The 'From' address does not match the 'Reply-To' or 'Return-Path' address, a common tactic to direct replies to the attacker.",
            "new_domain": "The sender's domain was recently registered. Phishing campaigns frequently use newly created domains to bypass reputation filters.",
            "suspicious_attachment": "Attachments with random-looking filenames or dangerous file types are a common malware delivery vector in phishing campaigns.",
            "scam": "Lottery, prize, and inheritance scams use financial lures to trick victims into revealing personal info or paying upfront fees.",
            "mass_mailing": "Legitimate emails are rarely sent to many unrelated recipients. Mass mailing to strangers is a hallmark of spam and phishing campaigns."
        }

    def _clean_and_normalize(self, text):
        """Removes zero-font evasion, HTML tags, and converts homoglyphs."""
        if not text:
            return ""
            
        # 1. Remove basic HTML tags to avoid zero-font/hidden text evasion
        clean_text = re.sub(r'<[^>]+>', ' ', text)
        
        # 2. Normalize spaces (removes zero-width spaces and normalizes gaps)
        clean_text = re.sub(r'[\u200B-\u200D\uFEFF]', '', clean_text)
        clean_text = re.sub(r'\s+', ' ', clean_text).strip()
        
        # 3. Transliterate to base Latin (handles Cyrillic typosquatting and accents)
        # For example: 'pаssword' (Cyrillic 'а') becomes 'password'
        clean_text = unidecode(clean_text)
        
        # 4. Optional: Handle 1337 $p34k simply
        # (Be careful here as it might break valid hashes, applying basic ones only)
        replacements = {
            '0': 'o', '3': 'e', '1': 'i', '5': 's', '7': 't'
        }
        for k, v in replacements.items():
            # Only replace if bounded by letters to avoid destroying numbers completely
            clean_text = re.sub(rf'(?<=[a-zA-Z]){k}(?=[a-zA-Z])', v, clean_text)

        return clean_text

    def _calculate_entropy(self, text):
        if not text:
            return 0
        counts = Counter(text)
        probs = [count / len(text) for count in counts.values()]
        return -sum(p * math.log2(p) for p in probs)

    @staticmethod
    def _get_root_domain(d):
        """Extract root domain (e.g. 'stripe.com' from 'dashboard.stripe.com')."""
        parts = d.split('.')
        if len(parts) > 2 and parts[-2] in ("co", "com", "org", "net", "edu", "gov", "mil", "ac", "gob", "or"):
            return ".".join(parts[-3:])
        return ".".join(parts[-2:]) if len(parts) >= 2 else d

    def _analyze_links(self, text, sender_domain=""):
        score = 0
        matches = []
        evidence = []
        links = re.findall(r'http[s]?://(?:[a-zA-Z]|[0-9]|[$-_@.&+]|[!*\\(\\),]|(?:%[0-9a-fA-F][0-9a-fA-F]))+', text)
        
        # Look for suspicious CTA placeholders in various languages
        cta_patterns = [
            r"\[LINK\]", r"\[ACCESO", r"\[ACCÉS", r"\[VER DOCUMENTO", r"\[VEURE DOCUMENT",
            r"\[PORTAL", r"\[VALIDAR", r"\[CONFIRMAR"
        ]
        
        for pattern in cta_patterns:
            match = re.search(pattern, text, re.IGNORECASE)
            if match:
                score += 0.3
                matches.append(f"Suspicious CTA/Link placeholder detected: {pattern}")
                evidence.append({
                    "text": match.group(0),
                    "category": "suspicious_link",
                    "explanation": "Placeholder for a malicious link or button."
                })
                break # Only count once
        
        # Determine sender's root domain for link consistency check
        sender_root = self._get_root_domain(sender_domain) if sender_domain else ""

        for link in links:
            # Extract link domain and check if it matches the sender
            link_domain_match = re.search(r'https?://([^/?#:]+)', link)
            link_domain = link_domain_match.group(1).lower() if link_domain_match else ""
            link_root = self._get_root_domain(link_domain) if link_domain else ""
            is_sender_link = sender_root and link_root == sender_root

            # Links to sender's own domain are consistent, not suspicious
            if not is_sender_link:
                score += 0.2
                matches.append(f"Hyperlink detected: {link}")
                evidence.append({
                    "text": link,
                    "category": "suspicious_link",
                    "explanation": "External links are the primary vector for phishing."
                })

            for compiled_pattern in self.compiled_url_patterns:
                match = compiled_pattern.search(link)
                if match:
                    score += 0.3
                    matches.append(f"Suspicious URL pattern/TLD matched")
                    evidence.append({
                        "text": link,
                        "category": "suspicious_link",
                        "explanation": f"This URL matches a known suspicious pattern."
                    })

            # Only penalize entropy if not from a known safe or sender domain
            safe_domains = ["linkedin.com", "licdn.com", "google.com", "microsoft.com", "transperfect.recruitee.com"]
            if sender_root:
                safe_domains.append(sender_root)
            if not any(safe_d in link.lower() for safe_d in safe_domains):
                if self._calculate_entropy(link) > 4.7:
                    score += 0.2
                    matches.append("High entropy in URL (potential obfuscation)")
                    evidence.append({
                        "text": link,
                        "category": "high_entropy",
                        "explanation": self.explanations["high_entropy"]
                    })
        return score, matches, evidence

    def _analyze_keywords(self, text):
        score = 0
        matches = []
        evidence = []
        found_categories = set()

        # Strip URLs to avoid matching keywords inside URL paths
        # (e.g. "unauthorized-login-attempt" in a support URL)
        clean_text = re.sub(r'https?://[^\s)]+', '', text)

        for category, compiled_patterns in self.compiled_categories.items():
            for pattern in compiled_patterns:
                match = pattern.search(clean_text)
                if match:
                    score += 0.15
                    matches.append(f"Keyword matched ({category})")
                    found_categories.add(category)
                    evidence.append({
                        "text": match.group(1),
                        "category": category,
                        "explanation": self.explanations.get(category, "Suspicious keyword.")
                    })
                    break  # One match per category is enough

        if len(found_categories) > 1:
            score += 0.1 * len(found_categories)
            matches.append(f"Multiple suspicious categories detected: {list(found_categories)}")
            
        return score, matches, evidence

    def _detect_intent(self, text, auth_passed=False):
        score = 0
        intents = []
        evidence = []

        # Strip URLs to avoid false positives from URL path keywords
        clean_text = re.sub(r'https?://[^\s)]+', '', text)

        # Authenticated senders (SPF+DKIM+DMARC pass) are far less likely
        # to be phishing -- reduce intent scores accordingly
        auth_factor = 0.3 if auth_passed else 1.0

        # Credential harvesting
        cred_match = self.intent_credential_re.search(clean_text)
        if cred_match and self.intent_cred_link_re.search(clean_text):
            score += 0.35 * auth_factor
            intents.append("Potential Credential Harvesting / Identity Validation")
            evidence.append({
                "text": cred_match.group(0),
                "category": "credential_harvesting",
                "explanation": self.explanations["credential_harvesting"]
            })

        # Audit / Security Threat
        audit_match = self.intent_audit_re.search(clean_text)
        if audit_match and self.intent_audit_sec_re.search(clean_text):
            score += 0.35 * auth_factor
            intents.append("Security Audit / Threat Lure")
            evidence.append({
                "text": audit_match.group(0),
                "category": "security",
                "explanation": self.explanations["security"]
            })

        # Financial fraud
        finance_match = self.intent_finance_re.search(clean_text)
        if finance_match and self.intent_finance_urg_re.search(clean_text):
            score += 0.4 * auth_factor
            intents.append("Potential Financial Fraud / CEO Fraud")
            evidence.append({
                "text": finance_match.group(0),
                "category": "financial",
                "explanation": "Financial urgency is a strong indicator of CEO fraud."
            })

        # HR/Recruitment Lure
        hr_match = self.intent_hr_re.search(clean_text)
        if hr_match and self.intent_cred_link_re.search(clean_text):
            score += 0.3 * auth_factor
            intents.append("HR/Recruitment Phishing Lure")
            evidence.append({
                "text": hr_match.group(0),
                "category": "hr_recruitment",
                "explanation": self.explanations["hr_recruitment"]
            })

        return score, intents, evidence

    def _analyze_headers(self, email_text):
        """Analyzes email headers for spoofing, authentication failures, and domain age."""
        score = 0
        matches = []
        evidence = []
        sender_domain = ""
        auth_all_pass = False

        try:
            # Parse the email (works with both raw EML format or simple text)
            msg = email.message_from_string(email_text, policy=default)

            # 1. Extract sender domain early (needed for auth bonus decision)
            from_header = msg.get('From', '')
            if from_header:
                dm = re.search(r'@([A-Za-z0-9.-]+\.[A-Za-z]{2,})', from_header)
                if dm:
                    sender_domain = dm.group(1).lower()

            # 2. Check Authentication-Results (SPF, DKIM, DMARC)
            auth_header = msg.get('Authentication-Results', '')
            if auth_header:
                auth_failures = []
                if re.search(r'spf=(fail|softfail|neutral|none)', auth_header, re.IGNORECASE):
                    auth_failures.append("SPF")
                if re.search(r'dkim=(fail|neutral|none)', auth_header, re.IGNORECASE):
                    auth_failures.append("DKIM")
                if re.search(r'dmarc=(fail|none)', auth_header, re.IGNORECASE):
                    auth_failures.append("DMARC")

                if auth_failures:
                    score += 0.4
                    failure_str = ", ".join(auth_failures)
                    matches.append(f"Authentication failure: {failure_str}")
                    evidence.append({
                        "text": auth_header[:100] + "...",
                        "category": "auth_failure",
                        "explanation": f"Email failed authentication checks: {failure_str}. {self.explanations['auth_failure']}"
                    })
                else:
                    # Check for full authentication pass (strong legitimacy signal)
                    # Only grant bonus to organizational domains -- free email providers
                    # (gmail, hotmail, etc.) pass auth for anyone who creates an account
                    spf_pass = bool(re.search(r'spf=pass', auth_header, re.IGNORECASE))
                    dkim_pass = bool(re.search(r'dkim=pass', auth_header, re.IGNORECASE))
                    dmarc_pass = bool(re.search(r'dmarc=pass', auth_header, re.IGNORECASE))
                    if spf_pass and dkim_pass and dmarc_pass:
                        # Only grant legitimacy to organizational domains
                        # Free email providers pass auth for anyone
                        if sender_domain and sender_domain not in _FREE_EMAIL_PROVIDERS:
                            auth_all_pass = True
                            score -= 0.3

            # 3. Sender Mismatch (From vs Reply-To)
            # Only penalize if domains don't match or aren't strongly related
            reply_to_header = msg.get('Reply-To', '')

            if from_header and reply_to_header:
                # Extract email addresses
                from_match = re.search(r'<([^>]+)>', from_header) or re.search(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b', from_header)
                reply_to_match = re.search(r'<([^>]+)>', reply_to_header) or re.search(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b', reply_to_header)

                from_email = from_match.group(1) if '<' in from_header else (from_match.group(0) if from_match else "")
                reply_to_email = reply_to_match.group(1) if '<' in reply_to_header else (reply_to_match.group(0) if reply_to_match else "")

                if from_email and reply_to_email:
                    from_domain = from_email.split('@')[-1].lower() if '@' in from_email else ""
                    reply_domain = reply_to_email.split('@')[-1].lower() if '@' in reply_to_email else ""

                    from_root = self._get_root_domain(from_domain)
                    reply_root = self._get_root_domain(reply_domain)

                    if from_root and reply_root and from_root != reply_root:
                        score += 0.4
                        matches.append(f"Sender domain mismatch: From ({from_root}) != Reply-To ({reply_root})")
                        evidence.append({
                            "text": f"From: {from_email}\nReply-To: {reply_to_email}",
                            "category": "sender_mismatch",
                            "explanation": self.explanations["sender_mismatch"]
                        })
                    
            # 4. Mass mailing detection (many unrelated recipients in To + Cc)
            to_header = msg.get('To', '')
            cc_header = msg.get('Cc', '')
            combined_recipients = (to_header or '') + ',' + (cc_header or '')
            all_recipients = re.findall(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', combined_recipients)
            if len(all_recipients) > 4:
                score += 0.3
                matches.append(f"Mass mailing: {len(all_recipients)} recipients in To+Cc")
                evidence.append({
                    "text": f"{len(all_recipients)} recipients",
                    "category": "mass_mailing",
                    "explanation": self.explanations["mass_mailing"]
                })

            # 5. Domain Age Check via WHOIS
            domain_to_check = None
            if from_header:
                email_match = re.search(r'\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Z|a-z]{2,})\b', from_header)
                if email_match:
                    domain_to_check = email_match.group(1)
            
            if domain_to_check:
                try:
                    w = whois.whois(domain_to_check)
                    creation_date = w.creation_date
                    
                    if creation_date:
                        # Handle case where creation_date is a list
                        if isinstance(creation_date, list):
                            creation_date = creation_date[0]
                        
                        # Ensure timezone awareness for subtraction
                        if creation_date.tzinfo is None:
                            creation_date = creation_date.replace(tzinfo=timezone.utc)
                            
                        age_days = (datetime.now(timezone.utc) - creation_date).days
                        
                        if age_days < 30:
                            score += 0.5  # Critical penalty for very new domains
                            matches.append(f"Suspiciously new domain: {domain_to_check} ({age_days} days old)")
                            evidence.append({
                                "text": f"Domain: {domain_to_check}\nAge: {age_days} days",
                                "category": "new_domain",
                                "explanation": self.explanations["new_domain"]
                            })
                except Exception as e:
                    log.debug("WHOIS lookup failed for %s: %s", domain_to_check, e)

            # Extract body text and detect attachments
            body = ""
            has_html = False
            dangerous_exts = {"exe", "scr", "bat", "cmd", "vbs", "js", "ps1", "msi", "hta", "wsf", "com", "pif", "lnk"}

            if msg.is_multipart():
                for part in msg.walk():
                    ctype = part.get_content_type()
                    if ctype == "text/plain":
                        payload = part.get_payload(decode=True)
                        if payload:
                            body += payload.decode(part.get_content_charset() or 'utf-8', errors='replace')
                    elif ctype == "text/html":
                        has_html = True

                    # Check for suspicious attachments
                    filename = part.get_filename()
                    if filename:
                        ext = filename.rsplit('.', 1)[-1].lower() if '.' in filename else ""
                        name_part = filename.rsplit('.', 1)[0] if '.' in filename else filename

                        # Random-looking filename (high entropy, no separators)
                        if len(name_part) >= 6 and not re.search(r'[\s_\-]', name_part):
                            name_entropy = self._calculate_entropy(name_part)
                            if name_entropy > 3.2:
                                score += 0.2
                                matches.append(f"Suspicious attachment: random-looking filename ({filename})")
                                evidence.append({
                                    "text": filename,
                                    "category": "suspicious_attachment",
                                    "explanation": self.explanations["suspicious_attachment"]
                                })

                        # Dangerous file extension
                        if ext in dangerous_exts:
                            score += 0.4
                            matches.append(f"Dangerous attachment type: .{ext} ({filename})")
                            evidence.append({
                                "text": filename,
                                "category": "suspicious_attachment",
                                "explanation": f"The .{ext} extension can execute code on the victim's machine."
                            })
            else:
                if msg.get_content_type() == "text/html":
                    has_html = True
                payload = msg.get_payload(decode=True)
                if payload:
                    body = payload.decode(msg.get_content_charset() or 'utf-8', errors='replace')

            # Include subject line in analyzed text (often contains key phishing indicators)
            subject = msg.get('Subject', '')
            parsed_text = body if body.strip() else email_text
            if subject and body.strip():
                parsed_text = subject + "\n" + parsed_text

            return score, matches, evidence, parsed_text, has_html, sender_domain, auth_all_pass

        except Exception as e:
            log.warning("Header parsing error: %s", e)
            return 0, [], [], email_text, False, "", False

    def _analyze_ai(self, text):
        try:
            system_prompt = "You are a cybersecurity expert specializing in detecting spear phishing attempts. Analyze the provided email content for indicators of phishing, social engineering, or malicious intent."
            prompt = f"""
            Analyze the following email content and determine if it is a phishing attempt.
            Provide a threat score from 0.0 to 1.0 (where 1.0 is definitely phishing).
            List specific reasons for your verdict.

            Return ONLY a valid JSON object with this exact structure:
            {{
                "is_suspicious": boolean,
                "threat_score": float,
                "reasons": ["reason 1", "reason 2"]
            }}

            Email Content:
            \"\"\"
            {text}
            \"\"\"
            """
            
            response_text = self.llm.generate(prompt, system_prompt=system_prompt, json_mode=True)

            fallback = {
                "is_suspicious": False,
                "threat_score": 0.0,
                "reasons": ["AI analysis returned invalid JSON format"]
            }
            return parse_llm_json(response_text, fallback=fallback)
                
        except Exception as e:
            log.warning("AI analysis failed: %s", e)
            return {
                "is_suspicious": True,
                "threat_score": 0.5,
                "reasons": [f"AI Analysis unavailable — defaulting to cautious assessment: {str(e)}"]
            }

    def get_token_usage(self):
        """Returns the token usage for the detector."""
        if hasattr(self, "llm") and hasattr(self.llm, "get_usage"):
            return self.llm.get_usage()
        return {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}

    def analyze(self, text, use_ai=False):
        # 1. Structural & Header Analysis
        header_score, header_reasons, header_evidence, parsed_body, is_html_email, sender_domain, auth_passed = self._analyze_headers(text)

        # 2. Evasion Detection & Normalization (Typosquatting, Zero-font)
        clean_body = self._clean_and_normalize(parsed_body)

        words = clean_body.split()

        # Evasion heuristic: detect zero-width characters or hidden HTML tags in non-HTML emails.
        is_evasion = False

        # Check if the parsed_body looks like it has HTML despite not having the header (when users copy-paste raw content)
        looks_like_html = bool(re.search(r'</?(html|body|div|span|table|td|tr|a|p|br|img)[^>]*>', parsed_body, re.IGNORECASE))

        if not is_html_email and not looks_like_html:
            zero_width_count = len(re.findall(r'[\u200B-\u200D\uFEFF]', parsed_body))
            if zero_width_count > 5:
                is_evasion = True
        elif not is_html_email and looks_like_html:
            is_evasion = True

        metadata = {
            "word_count": len(words),
            "entropy": round(self._calculate_entropy(clean_body), 2),
            "evasion_detected": is_evasion
        }

        # 3. Heuristic Base Evaluation
        total_score = header_score
        all_reasons = list(header_reasons)
        all_evidence = list(header_evidence)

        kw_score, kw_reasons, kw_evidence = self._analyze_keywords(clean_body)
        total_score += kw_score
        all_reasons.extend(kw_reasons)
        all_evidence.extend(kw_evidence)

        link_score, link_reasons, link_evidence = self._analyze_links(clean_body, sender_domain)
        total_score += link_score
        all_reasons.extend(link_reasons)
        all_evidence.extend(link_evidence)

        intent_score, intent_reasons, intent_evidence = self._detect_intent(clean_body, auth_passed)
        total_score += intent_score
        all_reasons.extend(intent_reasons)
        all_evidence.extend(intent_evidence)

        if metadata["evasion_detected"]:
            total_score += 0.2
            all_reasons.append("Detected possible text evasion/obfuscation techniques (HTML/Zero-font).")

        final_score = max(0.0, min(total_score, 1.0))
        is_suspicious = final_score > 0.5

        # 4. AI Hybrid Ensemble Mode
        if use_ai:
            ai_result = self._analyze_ai(clean_body) # Analyze the clean text
            ai_score = ai_result.get("threat_score", 0.0)
            ai_reasons = ai_result.get("reasons", [])
            
            # Ensemble logic: Weight heuristics 40% and AI 60%
            hybrid_score = (final_score * 0.4) + (ai_score * 0.6)
            
            # Combine reasons and evidence
            all_reasons.extend(f"[AI] {r}" for r in ai_reasons)
            
            return {
                "is_suspicious": hybrid_score > 0.5,
                "threat_score": round(hybrid_score, 2),
                "reasons": all_reasons,
                "evidence": all_evidence, 
                "metadata": metadata
            }

        # Standard Return (Heuristics Only)
        return {
            "is_suspicious": is_suspicious,
            "threat_score": round(final_score, 2),
            "reasons": all_reasons,
            "evidence": all_evidence, 
            "metadata": metadata
        }

if __name__ == "__main__":
    detector = SpearDetector()
    sample_ca = """
    """
    print(detector.analyze(sample_ca))
