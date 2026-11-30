"""Guess what kind of page we're looking at, so checks and suggestions fit it."""

from __future__ import annotations

import re
from urllib.parse import urlsplit

from .htmlparse import PageData, iter_schema_nodes, schema_types

PRICE_RE = re.compile(r"(?:[$€£¥₹]\s?\d[\d.,]*|\d[\d.,]*\s?(?:€|EUR|USD|GBP|\$))")
PHONE_RE = re.compile(r"(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{2,4}[\s.-]?\d{2,5}")
CART_RE = re.compile(r"\b(add to (cart|bag|basket)|buy now|aggiungi al carrello|in den warenkorb|ajouter au panier|añadir al carrito)\b", re.I)
ADDRESS_RE = re.compile(
    r"\b\d{1,5}\s+[A-Z][\w'.-]*(?:\s+[A-Z][\w'.-]*)*\s+(street|st\.?|avenue|ave\.?|road|rd\.?|boulevard|blvd\.?|lane|ln\.?|drive|dr\.?|way|court|ct\.?|place|pl\.?)\b"
    r"|\b(via|viale|piazza|corso|rue|calle|avenida|straße|strasse)\s+[A-Z]",
    re.I,
)
LOCAL_TYPES = {
    "LocalBusiness", "Restaurant", "Store", "Dentist", "Physician", "MedicalClinic", "LegalService",
    "Attorney", "AutoRepair", "BeautySalon", "HairSalon", "HomeAndConstructionBusiness", "Plumber",
    "Electrician", "RealEstateAgent", "FoodEstablishment", "CafeOrCoffeeShop", "Bakery", "BarOrPub",
    "Hotel", "LodgingBusiness", "ProfessionalService", "FinancialService", "HealthAndBeautyBusiness",
    "SportsActivityLocation", "AutomotiveBusiness", "ChildCare", "Library", "TravelAgency",
}
ARTICLE_TYPES = {"Article", "NewsArticle", "BlogPosting", "TechArticle", "Report", "ScholarlyArticle"}


def all_types(page: PageData) -> set[str]:
    types: set[str] = set(page.microdata_types) | set(page.rdfa_types)
    for block in page.jsonld:
        for node in iter_schema_nodes(block):
            types.update(schema_types(node))
    return types


def page_kind(page: PageData) -> str:
    types = all_types(page)
    path = urlsplit(page.url).path.lower()
    og_type = (page.meta_first("og:type") or "").lower()
    if path in ("", "/") or re.fullmatch(r"/[a-z]{2}(-[a-z]{2})?/?", path):
        return "home"
    if "Product" in types or "product" in og_type or (CART_RE.search(page.text) and PRICE_RE.search(page.text)):
        return "product"
    if types & ARTICLE_TYPES or og_type == "article" or re.search(r"/(blog|news|articles?|posts?)/.+", path):
        return "article"
    if types & LOCAL_TYPES:
        return "local"
    if re.search(r"/(category|categories|collections?|shop|c)/", path):
        return "category"
    if re.search(r"/(contact|contatti|kontakt|about|chi-siamo)", path):
        return "contact"
    return "other"


def local_signals(page: PageData) -> list[str]:
    signals = []
    if all_types(page) & LOCAL_TYPES:
        signals.append("LocalBusiness-type structured data")
    if page.tel_links:
        signals.append(f"tel: link ({page.tel_links[0]})")
    if page.address_blocks:
        signals.append("<address> element")
    if ADDRESS_RE.search(page.text):
        signals.append("street address in text")
    if any("google.com/maps" in u or "maps.google" in u for u in page.iframes + [l.url for l in page.links]):
        signals.append("Google Maps embed/link")
    return signals


def ecommerce_signals(page: PageData) -> list[str]:
    signals = []
    types = all_types(page)
    if "Product" in types:
        signals.append("Product structured data")
    if CART_RE.search(page.text):
        signals.append("add-to-cart wording")
    if PRICE_RE.search(page.text):
        signals.append("price in text")
    if (page.meta_first("og:type") or "").lower().startswith("product"):
        signals.append("og:type product")
    return signals
