from .aggregators import Adzuna, Reed
from .ats import Ashby, Greenhouse, Lever, SmartRecruiters, Workday
from .base import Adapter, RawJob, SourceError, SourceNotConfigured

ADAPTERS: dict[str, type[Adapter]] = {
    a.kind: a for a in (Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Reed, Adzuna)
}
AUTOMATED_KINDS = set(ADAPTERS)
MANUAL_KIND = "manual"

__all__ = ["ADAPTERS", "AUTOMATED_KINDS", "MANUAL_KIND", "Adapter", "RawJob", "SourceError", "SourceNotConfigured"]
