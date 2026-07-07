# -*- coding: utf-8 -*-
import logging
from ddgs import DDGS
import time

class GoogleSearch:
    """
    Motor de búsqueda OSINT Generalista.
    Diseñado para SPEARHEAD: Recolecta información amplia sin sesgos profesionales.
    Filtra solo 'basura técnica' (logins, captchas) pero mantiene todo el contexto semántico.
    """
    def __init__(self, api_key=None, cse_id=None):
        # Lista negra TÉCNICA (Universal para cualquier objetivo)
        self.garbage_terms = [
            "login", "sign up", "iniciar sesión", "registrarse", 
            "password", "forgot password", "captcha", "robot",
            "privacy policy", "terms of use", "cookies", "suscripción",
            "browser not supported", "access denied", "404 not found"
        ]
        # Dominios de alto ruido (Entretenimiento/Genéricos) que suelen causar falsos positivos
        self.noise_domains = [ 
            "tiktok.com", "pinterest.com", "ru.pinterest.com", 
            "tr.pinterest.com", "music.apple.com"
        ]
        
    def search(self, query, max_results=20):
        print(f"   [>] Ejecutando OSINT para: '{query}'")
        
        # 1. Preparación de la Query
        # Si es un nombre compuesto, forzamos comillas para evitar ruido
        # Ejemplo: Ismael Laya -> "Ismael Laya"
        if " " in query and '"' not in query and "site:" not in query:
            final_query = f'"{query}"'
        else:
            final_query = query

        results = []
        try:
            with DDGS() as ddgs:
                # Always search more to allow better filtering/deduplication
                search_limit = max_results * 2 if max_results > 0 else 40
                # backend='html' scrapes the actual DuckDuckGo HTML page, returning the
                # same rich snippets (job title, location, About…) that the browser shows.
                # The default 'api' backend returns degraded/generic snippets.
                ddgs_gen = ddgs.text(final_query, max_results=search_limit, backend='html')

                if ddgs_gen:
                    for r in ddgs_gen:
                        # 2. Filtro Técnico (Eliminar basura)
                        if self._is_clean(r, query):
                            # 3. Clasificación (Para ayudar al LLM después)
                            category = self._classify_source(r.get("href"), r.get("title"))
                            
                            results.append({
                                "title": r.get("title"),
                                "link": r.get("href"),
                                "snippet": r.get("body"),
                                "category": category
                            })

            # Devolvemos los resultados limpios (hasta el máximo pedido)
            unique_results = self._deduplicate(results)
            
            if unique_results:
                print(f"   [+] ¡Éxito! Recolectados {len(unique_results[:max_results])} activos de inteligencia.")
                return unique_results[:max_results]
            else:
                print("   [!] Búsqueda exacta sin resultados. Probando búsqueda amplia...")
                return self._fallback_broad_search(query)

        except Exception as e:
            print(f"   [!!!] Error de conexión: {e}")
            return []

    def _is_clean(self, result, original_query):
        """Devuelve False si es una página de login, ruido semántico o no es relevante."""
        href = result.get("href", "").lower()
        title = result.get("title", "") or ""
        body = result.get("body", "").lower()
        full_text = (title.lower() + " " + body)

        # A0. Filtro de resultados agregados (DuckDuckGo AI instant answers)
        # Títulos > 120 chars o con 3+ separadores " | " son resúmenes de múltiples resultados
        # que contaminan el análisis al mezclar personas distintas en un solo snippet.
        if len(title) > 120 or title.count(" | ") >= 3:
            return False

        title = title.lower()

        # A. Chequeo de Basura Técnica
        for garbage in self.garbage_terms:
            if garbage in full_text:
                return False

        # B. Filtro de Dominios de Alto Ruido
        # Solo permitimos estos dominios si el título coincide exactamente con la búsqueda (sin comillas)
        clean_q = original_query.replace('"', '').lower().strip()
        for noise_domain in self.noise_domains:
            if noise_domain in href:
                # Si es un dominio ruidoso, el nombre debe estar en el título de forma prominente
                if clean_q not in title:
                    return False
        
        # C. Chequeo de Identidad Estricto (Si parece un nombre de persona)
        # Si la query original tiene 2 o más palabras, forzamos que al menos 2 estén presentes
        query_parts = clean_q.split()
        if len(query_parts) >= 2:
            matches = sum(1 for part in query_parts if part in full_text and len(part) > 2)
            if matches < 2:
                return False
        elif not any(part in full_text for part in query_parts if len(part) > 3):
            return False

        return True

    def _classify_source(self, url, title):
        """Etiqueta la fuente para que el Agente Profiler entienda qué es."""
        url = url.lower()
        title = title.lower()
        
        if "linkedin.com" in url: return "PROFESSIONAL_SOCIAL"
        if "twitter.com" in url or "x.com" in url: return "SOCIAL_MEDIA_REALTIME"
        if "facebook.com" in url or "instagram.com" in url: return "SOCIAL_MEDIA_PERSONAL"
        
        # Patrones genéricos para certificaciones y logros (Agnóstico a la plataforma)
        cert_patterns = [
            "credential", "certificate", "badge", "verify", 
            "achievement", "diploma", "cert.", "accredited"
        ]
        if any(p in url or p in title for p in cert_patterns):
            return "CERTIFICATION_ACHIEVEMENT"
            
        if ".pdf" in url or "doc" in title: return "DOCUMENT_FILE"
        if "github" in url or "gitlab" in url or "stackoverflow" in url: return "TECHNICAL_PORTFOLIO"
        if "boe.es" in url or "gob.es" in url: return "OFFICIAL_RECORD"
        if "news" in url or "noticia" in url or "diario" in url: return "NEWS_MEDIA"
        return "GENERAL_WEB"

    def _deduplicate(self, results):
        """Elimina resultados con la misma URL."""
        seen = set()
        unique = []
        for r in results:
            if r['link'] not in seen:
                unique.append(r)
                seen.add(r['link'])
        return unique

    def _fallback_broad_search(self, query):
        """Si falla la exacta, busca sin comillas (último recurso)."""
        formatted_results = []
        try:
            with DDGS() as ddgs:
                clean_q = query.replace('"', '')
                # Try to clean up complex dork operators if present
                clean_q = clean_q.replace('(', '').replace(')', '').replace('OR', '')
                
                print(f"   [!] Fallback Broad Search: '{clean_q}'")
                broad_gen = ddgs.text(clean_q, max_results=5, backend='html')
                
                if broad_gen:
                    for r in broad_gen:
                        category = self._classify_source(r.get("href", ""), r.get("title", ""))
                        formatted_results.append({
                            "title": r.get("title"),
                            "link": r.get("href"),
                            "snippet": r.get("body"),
                            "category": category
                        })
            
            print(f"   [+] Fallback: Recolectados {len(formatted_results)} resultados amplios.")
            return formatted_results
        except Exception as e:
            print(f"   [!] Error en búsqueda amplia: {e}")
            return []

if __name__ == "__main__":
    gs = GoogleSearch()
    import json
    # PRUEBA: Busca lo que quieras aquí. 
    # Ejemplos: "Ismael Laya", "Elon Musk", "Panadería Manolo"
    res = gs.search("Ismael Laya") 
    print(json.dumps(res, indent=2, ensure_ascii=False))
