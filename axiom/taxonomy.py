"""Domain knowledge for discovery + matching.

Domains carry a *base affinity* to a structured-finance / securitisation profile. Affinities are
recalculated per candidate from CV evidence (see matching.py) — these are only priors.
Edit freely; the matching engine reads everything from here.
"""
from __future__ import annotations

# key: (label, base_affinity 0-1, title_terms, body_terms, positioning_hint)
DOMAINS: dict[str, dict] = {
    "securitisation": dict(
        label="Securitisation / ABS", affinity=1.0,
        title=["securiti", "abs", "asset-backed", "asset backed", "structured finance", "rmbs", "cmbs",
               "esoteric", "warehouse"],
        body=["securitisation", "securitization", "asset-backed", "asset backed", "abs ", "rmbs", "cmbs",
              "warehouse facilit", "forward flow", "forward-flow", "spv", "tranche", "waterfall",
              "credit enhancement", "originator", "loan tape", "servicer", "significant risk transfer", "srt"],
        hint="Lead with ownership of five ABS facility waterfall models, the KBRA review and new-facility structuring."),
    "structured_credit": dict(
        label="Structured credit / CLO", affinity=0.9,
        title=["structured credit", "clo", "cdo", "structured products", "structurer", "structuring"],
        body=["clo", "collateralised loan", "collateralized loan", "structured credit", "mezzanine tranche",
              "equity tranche", "ccc bucket", "oc test", "ic test", "intex"],
        hint="Frame waterfall/trigger modelling (pro-rata vs sequential, cash diversion) as directly portable to CLO tests."),
    "abf_private_credit": dict(
        label="Asset-based finance / Private credit", affinity=0.92,
        title=["private credit", "asset based", "asset-based", "specialty finance", "speciality finance",
               "direct lending", "private debt", "credit fund", "credit opportunities", "abf", "lending"],
        body=["private credit", "asset-based finance", "asset based finance", "specialty finance",
              "speciality finance", "direct lending", "private debt", "portfolio acquisition", "borrowing base",
              "advance rate", "consumer credit", "receivables", "fintech lending", "back-leverage"],
        hint="Emphasise portfolio acquisition pricing to target equity IRRs, borrowing-base/advance-rate mechanics and junior IRR attribution."),
    "dcm_financing": dict(
        label="DCM / Financing & structuring desks", affinity=0.92,
        title=["debt capital markets", "dcm", "financing", "leveraged finance", "levfin", "acquisition finance",
               "fund finance", "capital markets", "origination"],
        body=["debt capital markets", "bond issuance", "syndicat", "leveraged finance", "fund finance",
              "nav facilit", "subscription line", "financing solutions", "repo"],
        hint="Position as a capital-markets analyst who has run live facilities, rating-agency process and trustee/cash-manager setup."),
    "real_assets_debt": dict(
        label="CRE / Infrastructure / Data-centre debt", affinity=0.72,
        title=["real estate debt", "real estate finance", "cre ", "commercial real estate", "infrastructure debt",
               "infrastructure", "project finance", "data centre", "data center", "energy transition"],
        body=["real estate debt", "commercial real estate", "project finance", "infrastructure debt",
              "data centre", "data center", "dscr", "ltv", "senior loan", "whole loan", "construction loan"],
        hint="Use the mortgage pool model (LTV stresses, loss severity, leveraged financing with borrowing base) as the bridge."),
    "credit_research": dict(
        label="Credit research / Ratings", affinity=0.72,
        title=["credit analyst", "credit research", "corporate credit", "credit", "ratings", "rating analyst", "surveillance", "credit risk analyst",
               "underwriting", "underwriter"],
        body=["rating agency", "credit rating", "surveillance", "credit analysis", "credit research",
              "underwriting", "default", "loss given default", "credit memo", "credit committee"],
        hint="KBRA engagement (stress assumptions, presented results directly) is the hook for agency/credit roles."),
    "fixed_income_pm": dict(
        label="Fixed income / Credit investing", affinity=0.8,
        title=["fixed income", "credit investment", "portfolio manager", "investment analyst", "credit trading",
               "credit trader", "credit sales", "investment associate", "multi-sector"],
        body=["fixed income", "bonds", "spread", "relative value", "portfolio management", "credit trading",
              "duration", "yield"],
        hint="Pitch cash-flow/IRR rigour and loan-level analytics as investment-grade-ready analysis."),
    "quant_analytics": dict(
        label="Quant / Financial analytics", affinity=0.55,
        title=["quant", "quantitative", "analytics", "data analyst", "model", "modelling", "modeling", "research analyst"],
        body=["python", "pandas", "quantitative", "statistical", "model validation", "monte carlo", "time series"],
        hint="Lead with Theoretical Physics + Python automation (72h→3h investor reporting) and loan-level modelling."),
    "treasury_funding": dict(
        label="Treasury / Funding", affinity=0.62,
        title=["treasury", "funding", "liquidity", "alm", "balance sheet"],
        body=["treasury", "funding", "liquidity", "wholesale funding", "funding plan", "alm", "capital planning"],
        hint="You already run a non-bank lender's funding stack: facilities, refinancing scenarios, funding cost attribution."),
    "advisory": dict(
        label="Financial advisory / Valuations", affinity=0.5,
        title=["advisory", "valuation", "restructuring", "transaction services", "corporate finance", "m&a"],
        body=["valuation", "restructuring", "debt advisory", "financial advisory", "due diligence"],
        hint="Debt advisory is the closest fit — lead with facility structuring and financing negotiation support."),
    "risk": dict(
        label="Risk / Credit risk", affinity=0.4,
        title=["risk", "credit risk", "counterparty"],
        body=["credit risk", "risk management", "stress test", "expected loss", "ifrs 9", "pd ", "lgd"],
        hint="Highlight CPR/CDR/recovery analytics and stress scenario design."),
    "equity_other_fin": dict(
        label="Other financial services", affinity=0.35,
        title=["equity", "investment banking", "private equity", "wealth", "fund accounting", "operations"],
        body=["equity research", "m&a", "wealth management", "fund accounting"],
        hint="Adjacent — only pursue where modelling and capital markets exposure is valued."),
}

# Strong negative signals: roles outside the search universe regardless of employer.
OFF_UNIVERSE_TITLE = [
    "software engineer", "developer", "devops", "site reliability", "sre", "frontend", "front-end", "backend",
    "back-end", "full stack", "fullstack", "infrastructure engineer", "platform engineer", "security engineer",
    "designer", "ux", "ui ", "marketing", "recruiter", "talent", "people partner", "hr ", "human resources",
    "legal counsel", "lawyer", "paralegal", "office manager", "executive assistant", "receptionist", "facilities",
    "customer support", "customer service", "account executive", "sales development", "business development rep",
    "copywriter", "content", "social media", "machine learning engineer", "data engineer", "network engineer",
    "hardware", "fpga", "c++", "kernel", "it support", "helpdesk", "help desk", "product designer", "brand",
    "chef", "cook", "barista", "engineer", "engineering", "cybersecurity", "security", "account manager",
    "sales", "product manager", "product owner", "scrum", "technical program", "compliance officer",
    "financial crime", "fraud", "aml", "kyc",
]

# Skills: key -> (label, patterns). Candidate skills are detected from CV with the same patterns.
SKILLS: dict[str, tuple[str, list[str]]] = {
    "python": ("Python", ["python", "pandas", "numpy"]),
    "sql": ("SQL", ["sql"]),
    "excel": ("Excel / financial modelling", ["excel", "financial model", "spreadsheet"]),
    "vba": ("VBA", ["vba", "macro"]),
    "cashflow_modelling": ("Cash-flow modelling", ["cash flow model", "cash-flow model", "cashflow model",
                                                    "cash flow modelling", "cash-flow modelling", "cash flows"]),
    "waterfall": ("Waterfall modelling", ["waterfall"]),
    "loan_tape": ("Loan-tape / loan-level analysis", ["loan tape", "loan-level", "loan level", "pool data"]),
    "prepay_default": ("CPR/CDR/recovery analysis", ["cpr", "cdr", "prepayment", "recoveries", "loss severity",
                                                      "default rate"]),
    "irr_returns": ("IRR / return analysis", ["irr", "return attribution", "returns analysis"]),
    "structuring": ("Deal structuring", ["structuring", "structure transactions", "structure deals"]),
    "rating_agency": ("Rating-agency process", ["rating agenc", "kbra", "moody", "s&p", "fitch", "dbrs"]),
    "investor_reporting": ("Investor reporting", ["investor report"]),
    "intex": ("Intex", ["intex"]),
    "bloomberg": ("Bloomberg", ["bloomberg"]),
    "matlab": ("MATLAB", ["matlab"]),
    "r_lang": ("R", [" r programming", "r/python", "python/r", "python or r", "r or python"]),
    "dcf_valuation": ("DCF / valuation", ["dcf", "discounted cash flow", "valuation"]),
    "legal_docs": ("Transaction documentation", ["term sheet", "documentation", "legal docs", "offering memorand",
                                                  "prospectus", "facility agreement"]),
    "credit_analysis": ("Credit analysis", ["credit analysis", "credit performance", "credit memo", "credit assessment"]),
    "stress_testing": ("Scenario / stress testing", ["stress", "downside scenario", "scenario analysis", "sensitivit"]),
    "automation": ("Process automation", ["automat"]),
    "accounting": ("Accounting (ACA/ACCA)", ["aca", "acca", "chartered accountant", "ifrs"]),
    "derivatives": ("Derivatives / hedging", ["derivative", "swap", "hedg"]),
    "machine_learning": ("Machine learning", ["machine learning", "tensorflow", "keras", "scikit"]),
    "powerbi_tableau": ("BI tools", ["power bi", "tableau", "dashboard"]),
}

# Mandatory / eligibility patterns that may block an application.
ELIGIBILITY = [
    ("language", r"\b(fluent|native|business[- ]level|proficien\w*)\s+(in\s+)?(german|french|italian|spanish|dutch|japanese|mandarin|arabic|portuguese|swedish|polish|cantonese|korean)\b", "Language requirement"),
    ("language", r"\b(german|french|italian|spanish|dutch|japanese|mandarin|arabic|portuguese)\s+(speaker|language skills|is required|required|essential)", "Language requirement"),
    ("language", r"\b(german|french|italian|spanish|dutch|japanese|mandarin|arabic|portuguese|nordic|swedish|polish)[- ]speaking\b", "Language requirement"),
    ("clearance", r"\b(security clearance|sc clearance|dv clearance|developed vetting)\b", "Security clearance"),
    ("qualification", r"\b(qualified (accountant|solicitor|lawyer|actuary)|aca/acca qualified|aca qualified|acca qualified|chartered accountant required)\b", "Professional qualification"),
    ("qualification", r"\bcfa charter(holder)?\b", "CFA charter (you hold Level I)"),
    ("qualification", r"\b(phd|doctorate) (required|essential|in)\b", "PhD"),
    ("degree", r"\b(law degree|llb)\b", "Law degree"),
    ("visa", r"\b(no (visa )?sponsorship|unable to sponsor|must have (the )?right to work)\b", "Right to work / no sponsorship"),
]

SENIORITY = [
    # (key, label, title_patterns, fit_weight for ~1-3y profile)
    ("intern", "Intern / Placement", [r"\bintern", r"\bplacement\b", r"\bsummer\b", r"\binsight\b", r"\bspring week"], 0.15),
    ("graduate", "Graduate", [r"\bgraduate\b", r"\bgrad\b", r"\bentry[- ]level\b", r"\bnew grad"], 0.6),
    ("md", "MD / Partner / Head", [r"\bmanaging director\b", r"\bpartner\b", r"\bhead of\b", r"\bchief\b", r"\bcio\b", r"\bcfo\b"], 0.0),
    ("director", "Director / ED", [r"\bdirector\b", r"\bexecutive director\b", r"\bprincipal\b"], 0.05),
    ("vp", "VP / Senior Manager", [r"(?<!associate )(?<!assistant )\bportfolio manager\b", r"\bvp\b", r"\bvice president\b", r"\bavp\b", r"\bsenior manager\b", r"\blead\b", r"\bsenior associate\b"], 0.35),
    ("associate", "Associate", [r"\bassociate\b"], 0.9),
    ("senior_analyst", "Senior Analyst", [r"\bsenior analyst\b", r"\bsr\.? analyst\b"], 0.85),
    ("analyst", "Analyst", [r"\banalyst\b", r"\bassistant\b"], 1.0),
    ("manager", "Manager", [r"\bmanager\b"], 0.45),
    ("senior", "Senior (unspecified)", [r"\bsenior\b", r"\bsr\b"], 0.45),
    ("specialist", "Specialist / Other", [r"\bspecialist\b", r"\bofficer\b", r"\bexecutive\b"], 0.6),
]

# Strategic value of employer categories (0-1) for an ABS/credit career path.
CATEGORY_VALUE = {
    "credit_fund": 1.0, "investment_bank": 1.0, "asset_manager": 0.9, "hedge_fund": 0.85, "advisory": 0.8,
    "insurer_pension": 0.7, "specialty_lender": 0.6, "rating_agency": 0.5, "data_provider": 0.45,
    "trading_firm": 0.4, "fintech": 0.3, "market_infra": 0.3, "recruiter": 0.6, "aggregator": 0.6, "other": 0.5,
}

# Which side of the market an employer category sits on.
SIDE = {
    "credit_fund": "Buy-side", "asset_manager": "Buy-side", "hedge_fund": "Buy-side", "insurer_pension": "Buy-side",
    "investment_bank": "Sell-side", "advisory": "Sell-side", "specialty_lender": "Lender", "rating_agency": "Agency",
    "trading_firm": "Prop trading", "fintech": "Fintech", "data_provider": "Data / tech", "market_infra": "Market infra",
}

# Role function. Order matters: back/middle-office terms in the TITLE override generic front-office words
# (e.g. "Assistant Controller — CLO Products" is product control, not structuring) unless the title carries
# an unambiguous front-office term.
FRONT_OFFICE_STRONG = [
    "structurer", "structuring", "origination", "originator", "portfolio manager", "trader", "trading",
    "investment analyst", "investment associate", "investment professional", "investor", "investments",
    "private credit", "direct lending", "asset-backed finance", "asset based finance", "asset-based finance",
    "securitisation", "securitization", "structured finance", "structured credit", "leveraged finance",
    "debt capital markets", "dcm", "capital markets", "financing", "syndicat", "coverage", "underwriting",
    "investment banking", "m&a", "debt advisory", "special situations", "opportunistic credit", "credit opportunities",
    "abs ", "clo ", "rmbs", "cmbs", "real estate debt", "infrastructure debt", "fund finance", "deal team",
    "private equity", "credit analyst", "corporate credit", "credit research", "sales & trading", "credit sales",
    "fixed income", "multi-sector", "credit", "portfolio associate", "investment team",
]
MIDDLE_OFFICE = [
    "controller", "product control", "valuation", "risk", "model validation", "model risk", "compliance",
    "audit", "middle office", "portfolio monitoring", "performance", "reporting", "data analyst", "analytics",
    "treasury", "collateral", "client portfolio manager", "investor relations", "client service", "client solutions",
    "fund finance operations", "finance operations", "strategy analyst", "strategy and", "product analyst",
    "credit model", "pricing analyst", "fraud", "financial crime", "aml", "kyc",
]
BACK_OFFICE = [
    "operations", " ops", "settlement", "reconciliation", "fund accounting", "accountant", "accounting",
    " tax ", "payroll", "administrator", "administration", " legal", "counsel", "paralegal", "hr ", "people",
    "talent", "recruit", "office manager", "assistant to", "executive assistant", "facilities", "it support",
    "engineer", "developer", "designer", "marketing", "communications", "procurement",
    "support", "trading infrastructure", "trading systems", "infrastructure specialist", "shift trader", "trade flow",
]
FUNCTION_FIT = {"front": 1.0, "front_adjacent": 0.7, "middle": 0.3, "back": 0.0, "unclear": 0.55}
FUNCTION_LABEL = {"front": "Front office", "front_adjacent": "Front-office adjacent", "middle": "Middle office",
                  "back": "Back office / support", "unclear": "Function unclear"}

# Default discovery queries for keyword-based aggregators (editable in Settings — not a static whitelist;
# matching still scores everything returned).
DEFAULT_QUERIES = [
    # Front-office buy-side
    "private credit analyst", "private debt investment analyst", "asset based finance associate", "ABF analyst",
    "structured credit analyst", "credit investment analyst", "CLO analyst", "special situations analyst",
    "direct lending associate", "real estate debt analyst", "infrastructure debt analyst", "credit fund analyst",
    # IB structuring / financing desks
    "securitisation structurer", "structuring analyst", "securitisation associate", "ABS origination",
    "debt capital markets analyst", "leveraged finance analyst", "fund finance associate", "warehouse financing",
    "data centre financing", "structured finance analyst",
]
