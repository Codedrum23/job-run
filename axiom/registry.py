"""Seed employer & source registry.

AUTOMATED entries were verified live (public board returned data) on 2026-11-30.
MANUAL entries have no permitted machine-readable feed (custom portals, login walls, ToS restrictions):
they are never reported as "scanned" — they appear in Manual Sweep with a direct discovery link.
Add more via the Sources screen or by appending here (seeding is idempotent: new keys inserted,
existing rows untouched).
"""
from __future__ import annotations

import json
from urllib.parse import quote_plus

from . import db

# (employer, category, kind, config)
AUTOMATED = [
    # Hedge funds / multi-managers / trading firms (credit, quant, structured products teams)
    ("Man Group", "hedge_fund", "greenhouse", {"token": "mangroup"}),
    ("Point72", "hedge_fund", "greenhouse", {"token": "point72"}),
    ("Schonfeld", "hedge_fund", "greenhouse", {"token": "schonfeld"}),
    ("Squarepoint Capital", "hedge_fund", "greenhouse", {"token": "squarepointcapital"}),
    ("AQR Capital Management", "hedge_fund", "greenhouse", {"token": "aqr"}),
    ("Winton", "hedge_fund", "greenhouse", {"token": "winton"}),
    ("ExodusPoint", "hedge_fund", "greenhouse", {"token": "exoduspoint"}),
    ("Magnetar", "hedge_fund", "greenhouse", {"token": "magnetar"}),
    ("Jane Street", "trading_firm", "greenhouse", {"token": "janestreet"}),
    ("Tower Research Capital", "trading_firm", "greenhouse", {"token": "towerresearchcapital"}),
    ("Jump Trading", "trading_firm", "greenhouse", {"token": "jumptrading"}),
    ("IMC Trading", "trading_firm", "greenhouse", {"token": "imc"}),
    ("Flow Traders", "trading_firm", "greenhouse", {"token": "flowtraders"}),
    ("XTX Markets", "trading_firm", "greenhouse", {"token": "xtxmarketstechnologies"}),
    ("Virtu Financial", "trading_firm", "greenhouse", {"token": "virtu"}),
    ("Mako", "trading_firm", "greenhouse", {"token": "mako"}),
    # Private markets / credit / ABF (buy-side)
    ("HPS Investment Partners", "credit_fund", "greenhouse", {"token": "hpsinvestmentpartners"}),
    ("General Atlantic", "credit_fund", "greenhouse", {"token": "generalatlantic"}),
    ("Pemberton Asset Management", "credit_fund", "ashby", {"token": "pemberton"}),
    ("Redding Ridge (CLO manager)", "credit_fund", "greenhouse", {"token": "reddingridge"}),
    ("TPG (incl. Angelo Gordon ABF)", "credit_fund", "greenhouse", {"token": "tpgcareers"}),
    ("EQT", "credit_fund", "greenhouse", {"token": "eqtpartners"}),
    ("StepStone (Private Debt)", "credit_fund", "greenhouse", {"token": "stepstone"}),
    ("Lexington Partners", "credit_fund", "greenhouse", {"token": "lexingtonpartners"}),
    ("Arini Capital Management", "credit_fund", "greenhouse", {"token": "arinicapitalmanagement"}),
    ("Aksia", "asset_manager", "greenhouse", {"token": "aksia"}),
    # Asset managers (Workday public careers JSON)
    ("BlackRock", "asset_manager", "workday", {"host": "blackrock.wd1.myworkdayjobs.com", "tenant": "blackrock", "site": "BlackRock_Professional"}),
    ("PIMCO", "asset_manager", "workday", {"host": "pimco.wd1.myworkdayjobs.com", "tenant": "pimco", "site": "pimco-careers"}),
    ("Morgan Stanley", "investment_bank", "workday", {"host": "ms.wd5.myworkdayjobs.com", "tenant": "ms", "site": "External"}),
    # Insurance / pensions
    ("Rothesay", "insurer_pension", "greenhouse", {"token": "rothesaylife"}),
    # Specialty lenders / fintech lenders (ABS issuers & warehouse borrowers)
    ("Lendable", "specialty_lender", "ashby", {"token": "lendable"}),
    ("Zopa", "specialty_lender", "lever", {"token": "zopa"}),
    ("Funding Circle", "specialty_lender", "ashby", {"token": "fundingcircle"}),
    ("OakNorth", "specialty_lender", "ashby", {"token": "oaknorth"}),
    ("Liberis", "specialty_lender", "greenhouse", {"token": "liberis"}),
    ("Capital on Tap", "specialty_lender", "greenhouse", {"token": "capitalontap"}),
    ("Wayflyer", "specialty_lender", "ashby", {"token": "wayflyer"}),
    ("Abound", "specialty_lender", "ashby", {"token": "abound"}),
    ("Moneybox", "fintech", "ashby", {"token": "moneybox"}),
    ("Monzo", "specialty_lender", "greenhouse", {"token": "monzo"}),
    ("Zilch", "specialty_lender", "ashby", {"token": "zilch"}),
    ("Pagaya", "specialty_lender", "greenhouse", {"token": "pagaya"}),
    ("Affirm", "specialty_lender", "greenhouse", {"token": "affirm"}),
    ("Ebury", "fintech", "greenhouse", {"token": "ebury"}),
    ("GoCardless", "fintech", "greenhouse", {"token": "gocardless"}),
    ("Stripe", "fintech", "greenhouse", {"token": "stripe"}),
    ("Ramp", "fintech", "ashby", {"token": "ramp"}),
    ("Plaid", "fintech", "ashby", {"token": "plaid"}),
    ("Coinbase", "fintech", "greenhouse", {"token": "coinbase"}),
    ("Ripple", "fintech", "greenhouse", {"token": "ripple"}),
    ("B2C2", "trading_firm", "greenhouse", {"token": "b2c2"}),
    ("Flowdesk", "trading_firm", "greenhouse", {"token": "flowdesk"}),
    # Credit data / structured-finance analytics
    ("9fin", "data_provider", "ashby", {"token": "9fin"}),
    ("dv01", "data_provider", "greenhouse", {"token": "dv01"}),
    ("Numerix", "data_provider", "greenhouse", {"token": "numerix"}),
    ("Carta", "data_provider", "greenhouse", {"token": "carta"}),
    ("Nasdaq", "market_infra", "greenhouse", {"token": "nasdaq"}),
    # Advisory
    ("Lincoln International", "advisory", "greenhouse", {"token": "lincolninternational"}),
]

AGGREGATORS = [
    ("Reed.co.uk (API)", "aggregator", "reed", {}),
    ("Adzuna UK (API)", "aggregator", "adzuna", {}),
]

# (employer, category, careers_url, access_note)
_CUSTOM = "Custom careers portal — no permitted public feed"
MANUAL = [
    # Investment banks
    ("Goldman Sachs", "investment_bank", "https://higher.gs.com/results?LOCATION=London", _CUSTOM),
    ("J.P. Morgan", "investment_bank", "https://careers.jpmorgan.com/global/en/jobs?location=London", "Oracle HCM portal — no permitted public feed"),
    ("Barclays", "investment_bank", "https://search.jobs.barclays/search-jobs/London", _CUSTOM),
    ("HSBC", "investment_bank", "https://www.hsbc.com/careers/find-a-job", _CUSTOM),
    ("Citi", "investment_bank", "https://jobs.citi.com/location/london-jobs/287/2635167-6269131-2643743/4", _CUSTOM),
    ("Deutsche Bank", "investment_bank", "https://careers.db.com/professionals/search-roles/", _CUSTOM),
    ("BNP Paribas", "investment_bank", "https://group.bnpparibas/en/careers/all-job-offers", _CUSTOM),
    ("Société Générale", "investment_bank", "https://careers.societegenerale.com/en/search", _CUSTOM),
    ("Natixis CIB", "investment_bank", "https://www.natixis.com/en/careers", _CUSTOM),
    ("Crédit Agricole CIB", "investment_bank", "https://jobs.ca-cib.com/", _CUSTOM),
    ("UBS", "investment_bank", "https://www.ubs.com/global/en/careers/search-jobs.html", _CUSTOM),
    ("Nomura", "investment_bank", "https://www.nomura.com/europe/careers/", _CUSTOM),
    ("Mizuho", "investment_bank", "https://www.mizuhogroup.com/emea/careers", _CUSTOM),
    ("MUFG", "investment_bank", "https://www.mufgemea.com/careers/", _CUSTOM),
    ("SMBC", "investment_bank", "https://www.smbcgroup.com/emea/careers", _CUSTOM),
    ("Wells Fargo", "investment_bank", "https://www.wellsfargojobs.com/en/jobs/?location=London", _CUSTOM),
    ("Bank of America", "investment_bank", "https://careers.bankofamerica.com/en-us/job-search?ref=search&search=getAllJobs&location=London", _CUSTOM),
    ("Jefferies", "investment_bank", "https://www.jefferies.com/careers/", _CUSTOM),
    ("RBC Capital Markets", "investment_bank", "https://jobs.rbc.com/ca/en/capital-markets", _CUSTOM),
    ("NatWest Markets", "investment_bank", "https://jobs.natwestgroup.com/", _CUSTOM),
    ("Lloyds Banking Group", "investment_bank", "https://www.lloydsbankinggroup.com/careers.html", _CUSTOM),
    ("Santander CIB", "investment_bank", "https://www.santandercareers.co.uk/", _CUSTOM),
    ("ING", "investment_bank", "https://www.ing.jobs/global/vacancies", _CUSTOM),
    ("Rabobank", "investment_bank", "https://www.rabobank.jobs/en/", _CUSTOM),
    ("Lazard", "advisory", "https://www.lazard.com/careers/", _CUSTOM),
    ("Rothschild & Co", "advisory", "https://www.rothschildandco.com/en/careers/", _CUSTOM),
    ("Evercore", "advisory", "https://www.evercore.com/careers/", _CUSTOM),
    ("Houlihan Lokey", "advisory", "https://hl.com/careers/", _CUSTOM),
    ("PJT Partners", "advisory", "https://pjtpartners.com/careers", _CUSTOM),
    ("Alvarez & Marsal", "advisory", "https://www.alvarezandmarsal.com/careers", _CUSTOM),
    ("KPMG UK (Debt Advisory / Structured Finance)", "advisory", "https://www.kpmgcareers.co.uk/", _CUSTOM),
    ("Deloitte UK (Debt & Capital Advisory)", "advisory", "https://www2.deloitte.com/uk/en/careers.html", _CUSTOM),
    ("PwC UK (Structured Finance)", "advisory", "https://www.pwc.co.uk/careers.html", _CUSTOM),
    ("EY UK (Securitisation Advisory)", "advisory", "https://www.ey.com/en_uk/careers", _CUSTOM),
    # Rating agencies & SF analytics
    ("Moody's", "rating_agency", "https://careers.moodys.com/", _CUSTOM),
    ("S&P Global", "rating_agency", "https://careers.spglobal.com/jobs?location=London", _CUSTOM),
    ("Fitch Ratings", "rating_agency", "https://careers.fitch.group/", _CUSTOM),
    ("KBRA", "rating_agency", "https://www.kbra.com/careers", _CUSTOM),
    ("Morningstar DBRS", "rating_agency", "https://careers.morningstar.com/", _CUSTOM),
    ("Scope Ratings", "rating_agency", "https://www.scopegroup.com/careers", _CUSTOM),
    ("Intex", "data_provider", "https://www.intex.com/main/company_careers.php", _CUSTOM),
    ("Cardo AI", "data_provider", "https://cardoai.com/careers/", _CUSTOM),
    # Private credit / ABF / credit funds
    ("Blackstone (Credit & Insurance)", "credit_fund", "https://careers.blackstone.com/", _CUSTOM),
    ("Apollo", "credit_fund", "https://www.apollo.com/careers", _CUSTOM),
    ("KKR", "credit_fund", "https://www.kkr.com/careers", _CUSTOM),
    ("Carlyle (Global Credit)", "credit_fund", "https://www.carlyle.com/careers", _CUSTOM),
    ("Ares Management", "credit_fund", "https://www.aresmgmt.com/careers", _CUSTOM),
    ("Oaktree", "credit_fund", "https://www.oaktreecapital.com/careers", _CUSTOM),
    ("Sixth Street", "credit_fund", "https://sixthstreet.com/careers/", _CUSTOM),
    ("Blue Owl", "credit_fund", "https://www.blueowl.com/careers", _CUSTOM),
    ("Fortress Investment Group", "credit_fund", "https://www.fortress.com/careers", _CUSTOM),
    ("Castlelake", "credit_fund", "https://www.castlelake.com/careers/", _CUSTOM),
    ("Atalaya Capital (Blue Owl)", "credit_fund", "https://www.atalayacap.com/", _CUSTOM),
    ("Intermediate Capital Group", "credit_fund", "https://www.icgam.com/careers/", _CUSTOM),
    ("Hayfin", "credit_fund", "https://www.hayfin.com/careers/", _CUSTOM),
    ("Arcmont (Nuveen)", "credit_fund", "https://www.arcmont.com/", _CUSTOM),
    ("Pemberton", "credit_fund", "https://pembertonam.com/careers/", _CUSTOM),
    ("Alcentra / Franklin Templeton", "credit_fund", "https://www.franklintempleton.com/careers", _CUSTOM),
    ("Tikehau Capital", "credit_fund", "https://www.tikehaucapital.com/en/careers", _CUSTOM),
    ("CVC Credit", "credit_fund", "https://www.cvc.com/careers/", _CUSTOM),
    ("Permira Credit", "credit_fund", "https://www.permira.com/careers", _CUSTOM),
    ("Pollen Street Capital", "credit_fund", "https://www.pollenstreetcapital.com/careers", _CUSTOM),
    ("Värde Partners", "credit_fund", "https://www.varde.com/careers", _CUSTOM),
    ("Davidson Kempner", "credit_fund", "https://www.davidsonkempner.com/careers", _CUSTOM),
    ("Elliott", "hedge_fund", "https://www.elliottmgmt.com/careers/", _CUSTOM),
    ("TwentyFour Asset Management", "asset_manager", "https://www.twentyfouram.com/careers", "Specialist ABS/fixed-income manager — check directly"),
    ("Insight Investment", "asset_manager", "https://www.insightinvestment.com/careers/", _CUSTOM),
    ("M&G Investments", "asset_manager", "https://www.mandg.com/careers", _CUSTOM),
    ("Legal & General", "insurer_pension", "https://www.legalandgeneralgroup.com/careers/", _CUSTOM),
    ("Schroders (Capital)", "asset_manager", "https://www.schroders.com/en/careers/", _CUSTOM),
    ("abrdn", "asset_manager", "https://www.abrdn.com/en-gb/corporate/careers", _CUSTOM),
    ("Janus Henderson", "asset_manager", "https://www.janushenderson.com/en-gb/careers/", _CUSTOM),
    ("Aegon Asset Management", "asset_manager", "https://www.aegonam.com/en/careers/", _CUSTOM),
    ("Allianz Global Investors", "asset_manager", "https://www.allianzgi.com/en/careers", _CUSTOM),
    ("Phoenix Group", "insurer_pension", "https://www.thephoenixgroup.com/careers", _CUSTOM),
    ("Pension Insurance Corporation", "insurer_pension", "https://www.pensioncorporation.com/careers/", _CUSTOM),
    ("Aviva Investors", "insurer_pension", "https://www.avivainvestors.com/en-gb/about/careers/", _CUSTOM),
    ("Brookfield (Infrastructure Debt)", "credit_fund", "https://www.brookfield.com/careers", _CUSTOM),
    ("Macquarie", "investment_bank", "https://www.macquarie.com/uk/en/careers.html", _CUSTOM),
    ("DigitalBridge / Data-centre financiers", "credit_fund", "https://www.digitalbridge.com/careers", _CUSTOM),
    # UK specialty lenders / challenger banks (securitisation issuers)
    ("OakNorth", "specialty_lender", "https://oaknorth.com/careers/", _CUSTOM),
    ("Shawbrook", "specialty_lender", "https://www.shawbrook.co.uk/careers/", _CUSTOM),
    ("Paragon Bank", "specialty_lender", "https://www.paragonbankinggroup.co.uk/careers", _CUSTOM),
    ("OSB Group", "specialty_lender", "https://www.osb.co.uk/careers", _CUSTOM),
    ("Together Money", "specialty_lender", "https://togethermoney.com/careers", _CUSTOM),
    ("Pepper Money / Pepper Advantage", "specialty_lender", "https://www.pepper.money/careers", _CUSTOM),
    ("Funding Circle", "specialty_lender", "https://www.fundingcircle.com/uk/careers/", _CUSTOM),
    ("iwoca", "specialty_lender", "https://www.iwoca.co.uk/careers/", _CUSTOM),
    ("Starling Bank", "specialty_lender", "https://www.starlingbank.com/careers/", _CUSTOM),
    ("Allica Bank", "specialty_lender", "https://www.allica.bank/careers", _CUSTOM),
    ("Close Brothers", "specialty_lender", "https://www.closebrothers.com/careers", _CUSTOM),
    ("LendInvest", "specialty_lender", "https://www.lendinvest.com/careers/", _CUSTOM),
    ("Klarna", "specialty_lender", "https://www.klarna.com/careers/", _CUSTOM),
    # Recruiters (financial services specialists)
    ("Selby Jennings", "recruiter", "https://www.selbyjennings.co.uk/jobs", "Recruiter site — check manually"),
    ("Dartmouth Partners", "recruiter", "https://www.dartmouthpartners.com/jobs/", "Recruiter site — check manually"),
    ("Morgan McKinley", "recruiter", "https://www.morganmckinley.com/uk/jobs/london", "Recruiter site — check manually"),
    ("Robert Walters", "recruiter", "https://www.robertwalters.co.uk/jobs.html", "Recruiter site — check manually"),
    ("Michael Page Banking & FS", "recruiter", "https://www.michaelpage.co.uk/jobs/banking-financial-services/london", "Recruiter site — check manually"),
    ("Hays Banking", "recruiter", "https://www.hays.co.uk/jobs/banking", "Recruiter site — check manually"),
    ("Goodman Masson", "recruiter", "https://www.goodmanmasson.com/jobs", "Recruiter site — check manually"),
    ("Walker Hamill", "recruiter", "https://www.walkerhamill.com/jobs", "Recruiter site — check manually"),
    ("Bruin Financial", "recruiter", "https://www.bruinfinancial.com/jobs", "Recruiter site — check manually"),
    ("Fox Rodney", "recruiter", "https://www.foxrodney.com/", "Recruiter site — check manually"),
]


# Manual entries now covered by a verified automated board (switched off on seed, never deleted).
SUPERSEDED_MANUAL = ["Pemberton", "OakNorth", "Funding Circle"]


def _search_links() -> list[tuple]:
    q = "securitisation OR \"structured finance\" OR \"asset backed\" OR \"private credit\" OR CLO"
    return [
        ("LinkedIn Jobs — London SF/credit (24h)", "aggregator",
         f"https://www.linkedin.com/jobs/search/?keywords={quote_plus(q)}&location=London%2C%20England%2C%20United%20Kingdom&f_TPR=r86400",
         "LinkedIn User Agreement prohibits automated scraping — manual discovery link only"),
        ("eFinancialCareers — securitisation London", "aggregator",
         "https://www.efinancialcareers.co.uk/jobs?q=securitisation&location=London",
         "No public API; ToS restricts automated collection — manual link"),
        ("eFinancialCareers — structured credit London", "aggregator",
         "https://www.efinancialcareers.co.uk/jobs?q=structured%20credit&location=London", "Manual link"),
        ("eFinancialCareers — private credit London", "aggregator",
         "https://www.efinancialcareers.co.uk/jobs?q=private%20credit&location=London", "Manual link"),
        ("Indeed UK — securitisation (last 24h)", "aggregator",
         "https://uk.indeed.com/jobs?q=securitisation+OR+%22structured+finance%22&l=London&fromage=1",
         "Indeed has no public job-search API; CAPTCHA-protected — manual link"),
        ("Indeed UK — private credit analyst (last 24h)", "aggregator",
         "https://uk.indeed.com/jobs?q=%22private+credit%22+analyst&l=London&fromage=1", "Manual link"),
    ]


def _slug(s: str) -> str:
    import re
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]


def seed() -> int:
    rows = []
    for emp, cat, kind, cfg in AUTOMATED + AGGREGATORS:
        key = f"{kind}:{cfg.get('token') or cfg.get('tenant') or kind}"
        careers = {
            "greenhouse": f"https://job-boards.greenhouse.io/{cfg.get('token')}",
            "lever": f"https://jobs.lever.co/{cfg.get('token')}",
            "ashby": f"https://jobs.ashbyhq.com/{cfg.get('token')}",
            "workday": f"https://{cfg.get('host')}/{cfg.get('site')}",
            "reed": "https://www.reed.co.uk/developers/jobseeker",
            "adzuna": "https://developer.adzuna.com/",
        }.get(kind)
        note = {"reed": "Official API — requires free REED_API_KEY",
                "adzuna": "Official API — requires free ADZUNA_APP_ID/ADZUNA_APP_KEY",
                "workday": "Public careers-site JSON; rate-limited politely; details fetched only for new roles"}.get(kind, "Official public job-board API")
        rows.append((key, f"{emp} ({kind.title()})" if kind not in ("reed", "adzuna") else emp,
                     emp if kind not in ("reed", "adzuna") else None, cat, kind, json.dumps(cfg), careers, note))
    for emp, cat, url, note in MANUAL + _search_links():
        rows.append((f"manual:{_slug(emp)}", emp, emp if cat != "aggregator" else None, cat, "manual", "{}", url, note))
    n = 0
    with db.tx() as c:
        # Manual-sweep entries superseded by a verified automated board are switched off (not deleted).
        for e in SUPERSEDED_MANUAL:
                c.execute("UPDATE sources SET enabled=0, access_note='Superseded by automated board' WHERE key=? AND kind='manual'",
                          (f"manual:{_slug(e)}",))
        for r in rows:
            cur = c.execute("INSERT OR IGNORE INTO sources(key,name,employer,category,kind,config,careers_url,access_note,status)"
                            " VALUES(?,?,?,?,?,?,?,?,?)",
                            (*r, "manual_only" if r[4] == "manual" else "never_scanned"))
            n += cur.rowcount
    return n
