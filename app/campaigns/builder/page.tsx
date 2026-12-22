'use client'

import { outcomeLabel } from '@/lib/relationship'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabaseClient'
import { isRoleAddress, isValidEmail } from '@/lib/marketingImportHelpers'
import AppHeader from '@/app/components/AppHeader'
import { eligibleRows, screenTargets } from '../screen'
import { campaignFooter } from '../MarketingPreference'
import {
  hasAnyCompanyTag,
  hasCustomerCompanyTag,
  readCompanyTags,
} from '@/lib/companyTags'

type ExportRow = {
  contact_id: string | null
  company_id?: string | null
  first_name: string | null
  last_name: string | null
  company_name: string | null
  email: string | null
  email_address?: string | null
  role: string | null
  industry: string | null
  location: string | null
  size_band: string | null
  last_contact_date: string | null
  days_since_last_contact: number | string | null
  last_campaign_at?: string | null
  next_contact_opportunity: string | null
  outcome: string | null
  company_tags?: string[]
}

type ContactCompanyLookup = {
  id: string
  company_id: string | null
}

type CompanyTagLookup = {
  id: string
  tags: string[] | null
}

type CampaignEmailStatus =
  | 'deliverable'
  | 'risky'
  | 'missing'
  | 'invalid_format'

type CampaignRelationshipStatus = 'prospect' | 'customer' | 'quoted'

type ContactAgeFilter = 'all' | '30' | '60' | '90' | 'never'
type CampaignAgeFilter = 'all' | '30' | '60' | '90' | '180' | 'never'

type CampaignCompanyHistory = {
  company_id: string | null
  created_at: string | null
}

type CampaignRow = ExportRow & {
  company_id: string | null
  last_campaign_at: string | null
  campaign_email_status: CampaignEmailStatus
  campaign_email_note: string
  campaign_relationship_status: CampaignRelationshipStatus
  campaign_relationship_note: string
}

type MultiSelectOption = {
  value: string
  label: string
}

const sizeBandOptions: MultiSelectOption[] = [
  { value: 'micro', label: 'Micro: 1–10' },
  { value: 'small', label: 'Small: 11–50' },
  { value: 'medium', label: 'Medium: 51–250' },
  { value: 'large', label: 'Large: 251–1000' },
  { value: 'enterprise', label: 'Enterprise: 1000+' },
  { value: 'unknown', label: 'Unknown' },
  { value: '1-10', label: '1–10' },
  { value: '11-50', label: '11–50' },
  { value: '51-250', label: '51–250' },
  { value: '250+', label: '250+' },
]

export default function CampaignBuilderPage() {
  const [rows, setRows] = useState<CampaignRow[]>([])
  const [campaignName, setCampaignName] = useState('')
  const [campaignDetails, setCampaignDetails] = useState('')
  const [selectedSizeBands, setSelectedSizeBands] = useState<string[]>([])
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>([])
  const [selectedLocations, setSelectedLocations] = useState<string[]>([])
  const [includedTags, setIncludedTags] = useState<string[]>([])
  const [excludedTags, setExcludedTags] = useState<string[]>([])
  const [contactAgeFilter, setContactAgeFilter] =
    useState<ContactAgeFilter>('all')
  const [campaignAgeFilter, setCampaignAgeFilter] =
    useState<CampaignAgeFilter>('all')
  const [includeRiskyEmails, setIncludeRiskyEmails] = useState(true)
  const [includeInvalidEmails, setIncludeInvalidEmails] = useState(false)
  const [excludeCustomers, setExcludeCustomers] = useState(true)
  const [excludeQuotedCompanies, setExcludeQuotedCompanies] = useState(true)
  const [loading, setLoading] = useState(true)
  const [savingCampaign, setSavingCampaign] = useState(false)
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [lastSavedCampaignId, setLastSavedCampaignId] = useState<string | null>(
    null,
  )

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)

    if (params.get('due90') === 'true') {
      // Initialise the filter from the incoming campaign-builder query.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setContactAgeFilter('90')
    }

    // Existing initial data loader intentionally runs once on mount.
    // eslint-disable-next-line react-hooks/immutability
    loadRows()
  }, [])

  const industryOptions = useMemo(() => {
    return Array.from(
      new Set(
        rows
          .map((row) => row.industry)
          .filter((value): value is string => Boolean(value)),
      ),
    )
      .sort()
      .map((value) => ({ value, label: value }))
  }, [rows])

  const locationOptions = useMemo(() => {
    return Array.from(
      new Set(
        rows
          .map((row) => row.location)
          .filter((value): value is string => Boolean(value)),
      ),
    )
      .sort()
      .map((value) => ({ value, label: value }))
  }, [rows])

  const tagOptions = useMemo(() => {
    return Array.from(new Set(rows.flatMap((row) => readCompanyTags(row.company_tags))))
      .sort()
      .map((value) => ({ value, label: value }))
  }, [rows])

  const emailCounts = useMemo(() => {
    return rows.reduce(
      (counts, row) => {
        counts[row.campaign_email_status] += 1
        return counts
      },
      {
        deliverable: 0,
        risky: 0,
        missing: 0,
        invalid_format: 0,
      } as Record<CampaignEmailStatus, number>,
    )
  }, [rows])

  const contactAgeCounts = useMemo(() => {
    return {
      thirty: rows.filter((row) =>
        matchesContactAgeFilter(row.days_since_last_contact, '30'),
      ).length,
      sixty: rows.filter((row) =>
        matchesContactAgeFilter(row.days_since_last_contact, '60'),
      ).length,
      ninety: rows.filter((row) =>
        matchesContactAgeFilter(row.days_since_last_contact, '90'),
      ).length,
      never: rows.filter((row) =>
        matchesContactAgeFilter(row.days_since_last_contact, 'never'),
      ).length,
    }
  }, [rows])

  const customerCount = useMemo(() => {
    return rows.filter(
      (row) => row.campaign_relationship_status === 'customer',
    ).length
  }, [rows])

  const quotedCount = useMemo(() => {
    return rows.filter((row) => row.campaign_relationship_status === 'quoted')
      .length
  }, [rows])

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      const rowSizeBand = row.size_band || 'unknown'
      const rowIndustry = row.industry || ''
      const rowLocation = row.location || ''
      const matchesIncludedTags =
        includedTags.length === 0 || hasAnyCompanyTag(row.company_tags, includedTags)
      const matchesExcludedTags = !hasAnyCompanyTag(row.company_tags, excludedTags)

      const matchesSize =
        selectedSizeBands.length === 0 ||
        selectedSizeBands.includes(rowSizeBand)

      const matchesIndustry =
        selectedIndustries.length === 0 ||
        selectedIndustries.includes(rowIndustry)

      const matchesLocation =
        selectedLocations.length === 0 ||
        selectedLocations.includes(rowLocation)

      const matchesContactAge = matchesContactAgeFilter(
        row.days_since_last_contact,
        contactAgeFilter,
      )
      const matchesCampaignAge = matchesCampaignAgeFilter(
        row.last_campaign_at,
        campaignAgeFilter,
      )

      const isRisky = row.campaign_email_status === 'risky'

      const isInvalid =
        row.campaign_email_status === 'missing' ||
        row.campaign_email_status === 'invalid_format'

      const matchesEmailRules =
        (!isRisky || includeRiskyEmails) &&
        (!isInvalid || includeInvalidEmails)

      const isCustomer = row.campaign_relationship_status === 'customer'
      const isQuoted = row.campaign_relationship_status === 'quoted'

      const matchesCustomerRules = !excludeCustomers || !isCustomer
      const matchesQuotedRules = !excludeQuotedCompanies || !isQuoted

      return (
        matchesSize &&
        matchesIndustry &&
        matchesLocation &&
        matchesIncludedTags &&
        matchesExcludedTags &&
        matchesContactAge &&
        matchesCampaignAge &&
        matchesEmailRules &&
        matchesCustomerRules &&
        matchesQuotedRules
      )
    })
  }, [
    rows,
    selectedSizeBands,
    selectedIndustries,
    selectedLocations,
    includedTags,
    excludedTags,
    contactAgeFilter,
    campaignAgeFilter,
    includeRiskyEmails,
    includeInvalidEmails,
    excludeCustomers,
    excludeQuotedCompanies,
  ])

  const selectedCampaignRows = useMemo(() => {
    const rowsByContact = new Map<string, CampaignRow>()

    filteredRows.forEach((row, index) => {
      if (!row.company_id) return

      const contactKey =
        row.contact_id ||
        `${row.company_id}:${row.email?.trim().toLowerCase() || index}`

      if (!rowsByContact.has(contactKey)) rowsByContact.set(contactKey, row)
    })

    return Array.from(rowsByContact.values())
  }, [filteredRows])

  const selectedCompanyCount = useMemo(
    () =>
      new Set(selectedCampaignRows.map((row) => row.company_id)).size,
    [selectedCampaignRows],
  )

  const rowsWithoutCompanyId = useMemo(() => {
    return filteredRows.filter((row) => !row.company_id).length
  }, [filteredRows])

  const excludedCount = useMemo(() => {
    return rows.length - filteredRows.length
  }, [rows.length, filteredRows.length])

  async function loadRows() {
    setLoading(true)
    setMessage('')
    setErrorMessage('')

    const { data, error } = await supabase
      .from('mail_merge_export')
      .select('*')
      .order('company_name', { ascending: true })

    if (error) {
      setErrorMessage(error.message)
      setLoading(false)
      return
    }

    const exportRows = (data ?? []) as ExportRow[]

    const contactIds = Array.from(
      new Set(
        exportRows
          .map((row) => row.contact_id)
          .filter((value): value is string => Boolean(value)),
      ),
    )

    const contactCompanyMap = new Map<string, string | null>()

    if (contactIds.length > 0) {
      const chunks = chunkArray(contactIds, 500)

      for (const chunk of chunks) {
        const { data: contactRows, error: contactError } = await supabase
          .from('contacts')
          .select('id, company_id')
          .in('id', chunk)

        if (contactError) {
          setErrorMessage(contactError.message)
          break
        }

        ;((contactRows ?? []) as ContactCompanyLookup[]).forEach((contact) => {
          contactCompanyMap.set(contact.id, contact.company_id)
        })
      }
    }

    const companyIds = Array.from(
      new Set(
        exportRows
          .map((row) =>
            row.company_id ||
            (row.contact_id ? contactCompanyMap.get(row.contact_id) || null : null),
          )
          .filter((value): value is string => Boolean(value)),
      ),
    )
    const lastCampaignByCompany = new Map<string, string>()
    const tagsByCompany = new Map<string, string[]>()

    for (const chunk of chunkArray(companyIds, 500)) {
      const [campaignResult, companyResult] = await Promise.all([
        supabase
          .from('campaign_companies')
          .select('company_id, created_at')
          .in('company_id', chunk)
          .order('created_at', { ascending: false }),
        supabase
          .from('companies')
          .select('id, tags')
          .in('id', chunk),
      ])

      if (campaignResult.error || companyResult.error) {
        const error = campaignResult.error || companyResult.error
        setErrorMessage(error?.message || 'Company campaign data could not be loaded.')
        setLoading(false)
        return
      }

      ;((campaignResult.data ?? []) as CampaignCompanyHistory[]).forEach((campaignRow) => {
        if (
          campaignRow.company_id &&
          campaignRow.created_at &&
          !lastCampaignByCompany.has(campaignRow.company_id)
        ) {
          lastCampaignByCompany.set(campaignRow.company_id, campaignRow.created_at)
        }
      })
      ;((companyResult.data ?? []) as CompanyTagLookup[]).forEach((companyRow) => {
        tagsByCompany.set(companyRow.id, readCompanyTags(companyRow.tags))
      })
    }

    const enrichedRows = exportRows.map((row) => {
      const companyId =
        row.company_id ||
        (row.contact_id ? contactCompanyMap.get(row.contact_id) || null : null)
      return {
        ...row,
        email: row.email || row.email_address || null,
        company_id: companyId,
        last_campaign_at: companyId ? lastCampaignByCompany.get(companyId) || null : null,
        company_tags: companyId ? tagsByCompany.get(companyId) || [] : [],
      }
    })

    try {
      const checks = await screenTargets(enrichedRows)
      const eligible = enrichedRows.filter((_, i) => !checks[i].optedOut)
      setRows(eligible.map(addCampaignStatuses))
      if (eligible.length < enrichedRows.length) setMessage(`Excluded ${enrichedRows.length - eligible.length} marketing opt-outs.`)
    } catch (e) {
      setRows([])
      setErrorMessage((e as Error).message)
    }
    setLoading(false)
  }

  function resetFilters() {
    setSelectedSizeBands([])
    setSelectedIndustries([])
    setSelectedLocations([])
    setIncludedTags([])
    setExcludedTags([])
    setContactAgeFilter('all')
    setCampaignAgeFilter('all')
    setIncludeRiskyEmails(true)
    setIncludeInvalidEmails(false)
    setExcludeCustomers(true)
    setExcludeQuotedCompanies(true)
    setMessage('')
    setErrorMessage('')
    setLastSavedCampaignId(null)
  }

  async function downloadOnly() {
    const cleanedCampaignName = campaignName.trim()

    if (!cleanedCampaignName) {
      setErrorMessage('Give this campaign a name before downloading.')
      return
    }

    if (filteredRows.length === 0) {
      setErrorMessage('There are no contacts to export.')
      return
    }

    setMessage('')
    setErrorMessage('')
    setSavingCampaign(true)
    try {
      const ready = await eligibleRows(filteredRows)
      if (!ready.length) throw Error('No eligible contacts remain. Refresh to check contact preferences.')
      downloadCsvRows(cleanedCampaignName, ready)
      setMessage(`Downloaded "${cleanedCampaignName}" with ${ready.length} eligible contacts. Skipped ${filteredRows.length - ready.length}. This was not saved to campaign history.`)
    } catch (e) { setErrorMessage((e as Error).message) }
    finally { setSavingCampaign(false) }
  }

  async function saveCampaignAndMaybeDownload(shouldDownload: boolean) {
    const cleanedCampaignName = campaignName.trim()

    if (!cleanedCampaignName) {
      setErrorMessage('Give this campaign a name before saving.')
      return
    }

    if (filteredRows.length === 0) {
      setErrorMessage('There are no contacts to save.')
      return
    }

    if (selectedCampaignRows.length === 0) {
      setErrorMessage(
        'No selected rows have a company ID, so this campaign cannot be saved. Check that contacts are linked to companies.',
      )
      return
    }

    setSavingCampaign(true)
    setMessage('')
    setErrorMessage('')
    setLastSavedCampaignId(null)

    let eligible: CampaignRow[]
    try {
      eligible = await eligibleRows(selectedCampaignRows)
      if (!eligible.length) throw Error('No eligible contacts remain. Refresh to check contact preferences.')
    } catch (e) { setErrorMessage((e as Error).message); setSavingCampaign(false); return }
    const companies = new Set(eligible.map(row => row.company_id)).size
    const { data: campaignData, error: campaignError } = await supabase
      .from('campaigns')
      .insert({
        name: cleanedCampaignName,
        campaign_name: cleanedCampaignName,
        description: campaignDetails.trim() || `Created in Campaign Builder with ${eligible.length} eligible contacts across ${companies} companies.`,
      })
      .select('id, name, campaign_name')
      .single()

    if (campaignError || !campaignData) {
      setErrorMessage(campaignError?.message || 'Could not create campaign.')
      setSavingCampaign(false)
      return
    }

    const campaignCompanyPayload = eligible.map((row) => ({
      campaign_id: campaignData.id,
      company_id: row.company_id,
      contact_id: row.contact_id || null,
      email_address_used: row.email || null,
      email_status: 'selected',
      outcome: 'none',
      notes:
        row.campaign_email_status === 'deliverable'
          ? null
          : row.campaign_email_note,
    }))

    const { error: campaignCompaniesError } = await supabase
      .from('campaign_companies')
      .insert(campaignCompanyPayload)

    if (campaignCompaniesError) {
      setErrorMessage(campaignCompaniesError.message)
      setSavingCampaign(false)
      return
    }

    setLastSavedCampaignId(campaignData.id)
    let notice = `Saved "${cleanedCampaignName}" with ${eligible.length} contacts across ${companies} companies.`
    if (shouldDownload) {
      try {
        const ready = await eligibleRows(eligible)
        if (!ready.length) throw Error('No eligible contacts remain.')
        downloadCsvRows(cleanedCampaignName, ready)
        notice += ` Downloaded ${ready.length} eligible contacts.`
      } catch (e) { setErrorMessage('The campaign was saved. Download failed. ' + (e as Error).message) }
    }
    setMessage(notice)

    setSavingCampaign(false)
  }

  return (
    <main className="min-h-screen bg-stone-100 text-stone-900">
      <AppHeader />

      <section className="border-b border-stone-200 bg-gradient-to-br from-white via-stone-50 to-red-50">
        <div className="mx-auto max-w-7xl px-4 py-10">
          <Link href="/campaigns" className="text-sm font-bold text-red-600">
            ← Back to campaigns
          </Link>

          <div className="mt-6 max-w-3xl">
            <p className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-red-700">
              Campaign builder
            </p>

            <h1 className="mt-5 text-4xl font-black tracking-tight text-stone-950 md:text-5xl">
              Build, save and export campaign lists.
            </h1>

            <p className="mt-5 text-base leading-7 text-stone-600">
              Name your campaign, choose your filters, save the selected
              companies to campaign history and download a clean CSV.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/campaigns/history"
              className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-stone-700 hover:bg-stone-50"
            >
              View campaign history
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-8">
        <div className="grid gap-4 md:grid-cols-5">
          <SummaryCard label="Total contacts" value={rows.length} />
          <SummaryCard label="Campaign contacts" value={filteredRows.length} />
          <SummaryCard label="Selected companies" value={selectedCompanyCount} />
          <SummaryCard label="Customers" value={customerCount} urgent={customerCount > 0} />
          <SummaryCard label="Quoted" value={quotedCount} urgent={quotedCount > 0} />
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-4">
          <SummaryCard
            label="30+ days"
            value={contactAgeCounts.thirty}
            urgent={contactAgeCounts.thirty > 0}
          />

          <SummaryCard
            label="60+ days"
            value={contactAgeCounts.sixty}
            urgent={contactAgeCounts.sixty > 0}
          />

          <SummaryCard
            label="90+ days"
            value={contactAgeCounts.ninety}
            urgent={contactAgeCounts.ninety > 0}
          />

          <SummaryCard
            label="Never contacted"
            value={contactAgeCounts.never}
            urgent={contactAgeCounts.never > 0}
          />
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <SummaryCard
            label="Risky emails"
            value={emailCounts.risky}
            urgent={emailCounts.risky > 0}
          />

          <SummaryCard
            label="Invalid/missing"
            value={emailCounts.invalid_format + emailCounts.missing}
            urgent={emailCounts.invalid_format + emailCounts.missing > 0}
          />

          <SummaryCard
            label="Excluded by filters"
            value={excludedCount}
            urgent={excludedCount > 0}
          />
        </div>

        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h2 className="text-xl font-black text-stone-950">
                Campaign setup
              </h2>

              <p className="mt-1 text-sm text-stone-500">
                Filter by contact age, time since the last campaign, company
                size, industry, location, tags and email quality. Customers and
                quoted companies are excluded by default.
                Each download checks current opt-outs and skips invalid or changed addresses.
              </p>
              <div className="mt-3 rounded-xl bg-stone-50 p-3 text-sm text-stone-700">
                <strong>Reply-to footer</strong>
                <p className="mt-1 select-all">{campaignFooter}</p>
                <button type="button" className="mt-2 text-xs font-bold text-red-700 underline"
                  onClick={async () => {
                    try { await navigator.clipboard.writeText(campaignFooter); setMessage('Footer copied. Paste it into your campaign email and use a monitored reply address.') }
                    catch { setErrorMessage('Select and copy the footer text manually.') }
                  }}>Copy footer</button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold hover:bg-stone-50"
              >
                Reset filters
              </button>

              <button
                type="button"
                onClick={downloadOnly}
                disabled={savingCampaign || filteredRows.length === 0 || !campaignName.trim()}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Download only
              </button>

              <button
                type="button"
                onClick={() => saveCampaignAndMaybeDownload(false)}
                disabled={
                  savingCampaign ||
                  filteredRows.length === 0 ||
                  selectedCampaignRows.length === 0 ||
                  !campaignName.trim()
                }
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingCampaign ? 'Saving...' : 'Save campaign'}
              </button>

              <button
                type="button"
                onClick={() => saveCampaignAndMaybeDownload(true)}
                disabled={
                  savingCampaign ||
                  filteredRows.length === 0 ||
                  selectedCampaignRows.length === 0 ||
                  !campaignName.trim()
                }
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingCampaign ? 'Saving...' : 'Save & download'}
              </button>
            </div>
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr]">
            <label className="block">
              <span className="text-xs font-black uppercase tracking-wide text-stone-500">
                Campaign name
              </span>

              <input
                value={campaignName}
                onChange={(event) => setCampaignName(event.target.value)}
                placeholder="Example: Small business cyber review July"
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-red-500 focus:ring-4 focus:ring-red-50"
              />
            </label>

            <MultiSelectDropdown
              label="Company size"
              emptyLabel="All sizes"
              options={sizeBandOptions}
              selectedValues={selectedSizeBands}
              onChange={setSelectedSizeBands}
            />

            <MultiSelectDropdown
              label="Industry"
              emptyLabel="All industries"
              options={industryOptions}
              selectedValues={selectedIndustries}
              onChange={setSelectedIndustries}
            />

            <MultiSelectDropdown
              label="Location"
              emptyLabel="All locations"
              options={locationOptions}
              selectedValues={selectedLocations}
              onChange={setSelectedLocations}
            />
          </div>

          <label className="mt-4 block">
            <span className="text-xs font-black uppercase tracking-wide text-stone-500">
              Campaign details (optional)
            </span>
            <textarea
              value={campaignDetails}
              onChange={(event) => setCampaignDetails(event.target.value)}
              rows={4}
              placeholder="Describe the campaign’s purpose, audience and offer."
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-red-500 focus:ring-4 focus:ring-red-50"
            />
          </label>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <MultiSelectDropdown
              label="Include any tag"
              emptyLabel="Do not require a tag"
              options={tagOptions}
              selectedValues={includedTags}
              onChange={setIncludedTags}
            />

            <MultiSelectDropdown
              label="Exclude any tag"
              emptyLabel="Do not exclude by tag"
              options={tagOptions}
              selectedValues={excludedTags}
              onChange={setExcludedTags}
            />
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <label className="block rounded-xl border border-stone-300 bg-white px-4 py-3">
              <span className="text-xs font-black uppercase tracking-wide text-stone-500">
                Last contacted
              </span>

              <select
                value={contactAgeFilter}
                onChange={(event) =>
                  setContactAgeFilter(event.target.value as ContactAgeFilter)
                }
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-bold outline-none focus:border-red-500 focus:ring-4 focus:ring-red-50"
              >
                <option value="all">Any contact age</option>
                <option value="30">Not contacted for 30+ days</option>
                <option value="60">Not contacted for 60+ days</option>
                <option value="90">Not contacted for 90+ days</option>
                <option value="never">Never contacted / unknown</option>
              </select>
            </label>

            <label className="block rounded-xl border border-stone-300 bg-white px-4 py-3">
              <span className="text-xs font-black uppercase tracking-wide text-stone-500">
                Last campaign
              </span>

              <select
                value={campaignAgeFilter}
                onChange={(event) =>
                  setCampaignAgeFilter(event.target.value as CampaignAgeFilter)
                }
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-bold outline-none focus:border-red-500 focus:ring-4 focus:ring-red-50"
              >
                <option value="all">Any campaign age</option>
                <option value="30">No campaign for 30+ days</option>
                <option value="60">No campaign for 60+ days</option>
                <option value="90">No campaign for 90+ days</option>
                <option value="180">No campaign for 180+ days</option>
                <option value="never">Never included in a campaign</option>
              </select>
            </label>

            <CheckboxCard
              checked={includeRiskyEmails}
              onChange={setIncludeRiskyEmails}
              label="Include risky emails"
            />

            <CheckboxCard
              checked={includeInvalidEmails}
              onChange={setIncludeInvalidEmails}
              label="Include invalid or missing emails"
            />

            <CheckboxCard
              checked={excludeCustomers}
              onChange={setExcludeCustomers}
              label="Exclude existing customers"
            />

            <CheckboxCard
              checked={excludeQuotedCompanies}
              onChange={setExcludeQuotedCompanies}
              label="Exclude quoted / negotiating companies"
            />
          </div>

          <div className="mt-5 rounded-2xl border border-stone-200 bg-stone-50 p-4">
            <p className="text-xs font-black uppercase tracking-wide text-stone-500">
              Campaign safety
            </p>

            <div className="mt-3 grid gap-2 text-sm md:grid-cols-5">
              <CountPill
                label="Looks usable"
                value={emailCounts.deliverable}
                tone="good"
              />

              <CountPill
                label="Risky / role"
                value={emailCounts.risky}
                tone="warning"
              />

              <CountPill
                label="Invalid"
                value={emailCounts.invalid_format}
                tone="bad"
              />

              <CountPill
                label="Missing"
                value={emailCounts.missing}
                tone="bad"
              />

              <CountPill
                label="Customers/quoted"
                value={customerCount + quotedCount}
                tone="warning"
              />
            </div>

            <p className="mt-3 text-sm text-stone-600">
              {excludedCount} contact
              {excludedCount === 1 ? ' is' : 's are'} currently excluded.
            </p>

            {rowsWithoutCompanyId > 0 ? (
              <p className="mt-2 text-sm font-semibold text-amber-700">
                {rowsWithoutCompanyId} selected contact
                {rowsWithoutCompanyId === 1 ? '' : 's'} cannot be saved to
                campaign history because they are not linked to a company.
              </p>
            ) : null}
          </div>

          {lastSavedCampaignId ? (
            <div className="mt-5 rounded-2xl border border-green-200 bg-green-50 p-4">
              <p className="font-bold text-green-800">
                Campaign saved successfully.
              </p>

              <Link
                href={`/campaigns/${lastSavedCampaignId}`}
                className="mt-3 inline-flex rounded-xl bg-green-700 px-4 py-2 text-sm font-bold text-white hover:bg-green-800"
              >
                Open saved campaign
              </Link>
            </div>
          ) : null}

          {message ? (
            <p className="mt-4 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-700">
              {message}
            </p>
          ) : null}

          {errorMessage ? (
            <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
              {errorMessage}
            </p>
          ) : null}
        </div>

        <div className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-200 p-5">
            <h2 className="text-xl font-black text-stone-950">
              Campaign preview
            </h2>

            <p className="mt-1 text-sm text-stone-500">
              Showing the first 100 matching contacts. The CSV download includes
              all matching contacts.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Email status</th>
                  <th className="px-4 py-3">Tags</th>
                  <th className="px-4 py-3">Relationship</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Industry</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Days since contact</th>
                  <th className="px-4 py-3">Company</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td className="px-4 py-5 text-stone-500" colSpan={11}>
                      Loading contacts...
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td className="px-4 py-5 text-stone-500" colSpan={11}>
                      No contacts match this campaign.
                    </td>
                  </tr>
                ) : (
                  filteredRows.slice(0, 100).map((row, index) => (
                    <tr
                      key={`${row.company_id || 'no-company'}-${
                        row.contact_id || index
                      }`}
                      className="border-t border-stone-100"
                    >
                      <td className="px-4 py-3 font-semibold text-stone-900">
                        {[row.first_name, row.last_name]
                          .filter(Boolean)
                          .join(' ') || '-'}
                      </td>

                      <td className="px-4 py-3">{row.company_name || '-'}</td>
                      <td className="px-4 py-3">{row.email || '-'}</td>

                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <EmailStatusBadge
                            status={row.campaign_email_status}
                          />
                          <span className="text-xs text-stone-500">
                            {row.campaign_email_note}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex max-w-48 flex-wrap gap-1">
                          {readCompanyTags(row.company_tags).length
                            ? readCompanyTags(row.company_tags).map((tag) => (
                                <span key={tag} className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">{tag}</span>
                              ))
                            : <span className="text-stone-400">-</span>}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <RelationshipBadge
                            status={row.campaign_relationship_status}
                          />
                          <span className="text-xs text-stone-500">
                            {row.campaign_relationship_note}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-bold text-stone-600">
                          {row.size_band || 'unknown'}
                        </span>
                      </td>

                      <td className="px-4 py-3">{row.industry || '-'}</td>
                      <td className="px-4 py-3">{row.location || '-'}</td>

                      <td
                        className={`px-4 py-3 ${
                          Number(row.days_since_last_contact ?? 0) >= 90
                            ? 'font-black text-red-600'
                            : 'text-stone-600'
                        }`}
                      >
                        {formatDaysSinceContact(row.days_since_last_contact)}
                      </td>

                      <td className="px-4 py-3">
                        {row.company_id ? (
                          <Link
                            href={`/companies/${row.company_id}`}
                            className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-stone-700 hover:bg-stone-50"
                          >
                            Open
                          </Link>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700">
                            Not linked
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {filteredRows.length > 100 ? (
            <div className="border-t border-stone-200 p-4 text-sm text-stone-500">
              Showing first 100 rows only. The CSV includes all{' '}
              {filteredRows.length} matching contacts.
            </div>
          ) : null}
        </div>
      </section>
    </main>
  )
}

function addCampaignStatuses(row: ExportRow): CampaignRow {
  const emailStatus = getCampaignEmailStatus(row)
  const relationshipStatus = getCampaignRelationshipStatus(row.outcome, row.company_tags)

  return {
    ...row,
    email: row.email || row.email_address || null,
    company_id: row.company_id || null,
    last_campaign_at: row.last_campaign_at || null,
    ...emailStatus,
    ...relationshipStatus,
  }
}

function getCampaignEmailStatus(row: ExportRow): {
  campaign_email_status: CampaignEmailStatus
  campaign_email_note: string
} {
  const email = (row.email || row.email_address || '').trim().toLowerCase()

  if (!email) {
    return {
      campaign_email_status: 'missing',
      campaign_email_note: 'Email address is missing.',
    }
  }

  if (!isValidEmail(email)) {
    return {
      campaign_email_status: 'invalid_format',
      campaign_email_note: 'Email address format is invalid.',
    }
  }

  if (isRoleAddress(email)) {
    return {
      campaign_email_status: 'risky',
      campaign_email_note: 'Shared address such as info@, sales@ or admin@.',
    }
  }

  return {
    campaign_email_status: 'deliverable',
    campaign_email_note: 'Email format looks usable.',
  }
}

function getCampaignRelationshipStatus(outcome: string | null, companyTags: unknown): {
  campaign_relationship_status: CampaignRelationshipStatus
  campaign_relationship_note: string
} {
  const cleaned = outcome?.trim().toLowerCase() || ''

  if (hasCustomerCompanyTag(companyTags)) {
    return {
      campaign_relationship_status: 'customer',
      campaign_relationship_note: 'Marked as a customer by company tag.',
    }
  }

  if (cleaned === 'customer' || cleaned === 'won') {
    return {
      campaign_relationship_status: 'customer',
      campaign_relationship_note: outcome || 'Existing customer.',
    }
  }

  if (
    cleaned === 'quote sent' ||
    cleaned === 'negotiating' ||
    cleaned === 'quoted'
  ) {
    return {
      campaign_relationship_status: 'quoted',
      campaign_relationship_note: outcome || 'Quoted or active sales lead.',
    }
  }

  return {
    campaign_relationship_status: 'prospect',
    campaign_relationship_note: outcomeLabel(outcome || 'No customer/quote outcome.'),
  }
}

function matchesContactAgeFilter(
  daysSinceLastContact: number | string | null,
  filter: ContactAgeFilter,
) {
  if (filter === 'all') return true

  if (
    daysSinceLastContact === null ||
    daysSinceLastContact === undefined ||
    daysSinceLastContact === ''
  ) {
    return filter === 'never' || filter === '30' || filter === '60' || filter === '90'
  }

  const days = Number(daysSinceLastContact)

  if (Number.isNaN(days)) {
    return filter === 'never' || filter === '30' || filter === '60' || filter === '90'
  }

  if (filter === 'never') return false
  if (filter === '30') return days >= 30
  if (filter === '60') return days >= 60
  if (filter === '90') return days >= 90

  return true
}

function matchesCampaignAgeFilter(
  lastCampaignAt: string | null,
  filter: CampaignAgeFilter,
) {
  if (filter === 'all') return true
  if (!lastCampaignAt) return true
  if (filter === 'never') return false

  const timestamp = new Date(lastCampaignAt).getTime()
  if (Number.isNaN(timestamp)) return true

  const daysSinceCampaign = Math.floor(
    (Date.now() - timestamp) / (1000 * 60 * 60 * 24),
  )
  return daysSinceCampaign >= Number(filter)
}

function formatDaysSinceContact(value: number | string | null) {
  if (value === null || value === undefined || value === '') return 'Never'

  const days = Number(value)

  if (Number.isNaN(days)) return 'Unknown'

  return days
}

function downloadCsvRows(campaignName: string, rows: CampaignRow[]) {
  const headers = [
    'Campaign Name',
    'First Name',
    'Last Name',
    'Company Name',
    'Email Address',
    'Email Status',
    'Email Note',
    'Relationship Status',
    'Relationship Note',
    'Company Tags',
    'Role',
    'Industry',
    'Location',
    'Size Band',
    'Days Since Last Contact',
    'Next Contact Opportunity',
    'Outcome',
  ]

  const lines = rows.map((row) =>
    [
      campaignName,
      row.first_name,
      row.last_name,
      row.company_name,
      row.email,
      row.campaign_email_status,
      row.campaign_email_note,
      row.campaign_relationship_status,
      row.campaign_relationship_note,
      readCompanyTags(row.company_tags).join(' '),
      row.role,
      row.industry,
      row.location,
      row.size_band,
      row.days_since_last_contact,
      row.next_contact_opportunity,
      outcomeLabel(row.outcome ?? ''),
    ]
      .map(csvEscape)
      .join(','),
  )

  const csv = [headers.join(','), ...lines].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = `${slugifyCampaignName(campaignName)}-${new Date()
    .toISOString()
    .slice(0, 10)}.csv`
  link.click()

  URL.revokeObjectURL(url)
}

function MultiSelectDropdown({
  label,
  emptyLabel,
  options,
  selectedValues,
  onChange,
}: {
  label: string
  emptyLabel: string
  options: MultiSelectOption[]
  selectedValues: string[]
  onChange: (values: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (!dropdownRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function dismissWithKeyboard(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', dismissWithKeyboard)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', dismissWithKeyboard)
    }
  }, [])

  function toggleValue(value: string) {
    if (selectedValues.includes(value)) {
      onChange(selectedValues.filter((item) => item !== value))
      return
    }

    onChange([...selectedValues, value])
  }

  const selectedLabel =
    selectedValues.length === 0
      ? emptyLabel
      : selectedValues.length === 1
        ? options.find((option) => option.value === selectedValues[0])?.label ||
          selectedValues[0]
        : `${selectedValues.length} selected`

  return (
    <div ref={dropdownRef} className="relative block">
      <span className="text-xs font-black uppercase tracking-wide text-stone-500">
        {label}
      </span>

      <details open={open} className="group mt-1">
        <summary
          onClick={(event) => {
            event.preventDefault()
            setOpen((current) => !current)
          }}
          className="flex cursor-pointer list-none items-center justify-between rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50 group-open:border-red-500 group-open:ring-4 group-open:ring-red-50"
        >
          <span className="truncate">{selectedLabel}</span>
          <span className="ml-2 text-xs text-stone-400">▼</span>
        </summary>

        <div className="absolute z-20 mt-2 max-h-72 w-full overflow-y-auto rounded-xl border border-stone-200 bg-white p-2 shadow-xl">
          {selectedValues.length > 0 ? (
            <button
              type="button"
              onClick={() => onChange([])}
              className="mb-2 w-full rounded-lg bg-stone-100 px-3 py-2 text-left text-xs font-bold text-stone-600 hover:bg-stone-200"
            >
              Clear selection
            </button>
          ) : null}

          {options.length === 0 ? (
            <p className="px-3 py-2 text-sm text-stone-500">
              No options available.
            </p>
          ) : (
            <div className="space-y-1">
              {options.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <input
                    type="checkbox"
                    checked={selectedValues.includes(option.value)}
                    onChange={() => toggleValue(option.value)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </details>
    </div>
  )
}

function CheckboxCard({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
}) {
  return (
    <label className="flex items-center gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-bold">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  )
}

function EmailStatusBadge({ status }: { status: CampaignEmailStatus }) {
  const classes =
    status === 'deliverable'
      ? 'bg-green-100 text-green-800'
      : status === 'risky'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-red-100 text-red-800'

  return (
    <span
      className={`w-fit rounded-full px-2 py-1 text-xs font-bold ${classes}`}
    >
      {status.replaceAll('_', ' ')}
    </span>
  )
}

function RelationshipBadge({
  status,
}: {
  status: CampaignRelationshipStatus
}) {
  const classes =
    status === 'prospect'
      ? 'bg-green-100 text-green-800'
      : status === 'quoted'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-blue-100 text-blue-800'

  return (
    <span
      className={`w-fit rounded-full px-2 py-1 text-xs font-bold ${classes}`}
    >
      {status}
    </span>
  )
}

function CountPill({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone: 'good' | 'warning' | 'bad'
}) {
  const classes =
    tone === 'good'
      ? 'bg-green-50 text-green-800 ring-green-100'
      : tone === 'warning'
        ? 'bg-amber-50 text-amber-800 ring-amber-100'
        : 'bg-red-50 text-red-800 ring-red-100'

  return (
    <div className={`rounded-xl px-3 py-2 font-bold ring-1 ${classes}`}>
      {label}: {value}
    </div>
  )
}

function slugifyCampaignName(value: string) {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'campaign'
  )
}

function csvEscape(value: unknown) {
  if (value === null || value === undefined) return ''

  const stringValue = String(value)

  if (
    stringValue.includes(',') ||
    stringValue.includes('"') ||
    stringValue.includes('\n') ||
    stringValue.includes('\r')
  ) {
    return `"${stringValue.replaceAll('"', '""')}"`
  }

  return stringValue
}

function chunkArray<T>(items: T[], chunkSize: number) {
  const chunks: T[][] = []

  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize))
  }

  return chunks
}

function SummaryCard({
  label,
  value,
  urgent = false,
}: {
  label: string
  value: number
  urgent?: boolean
}) {
  return (
    <div
      className={`rounded-2xl border bg-white p-5 shadow-sm ${
        urgent ? 'border-red-300 ring-4 ring-red-50' : 'border-stone-200'
      }`}
    >
      <p className="text-sm font-bold text-stone-500">{label}</p>

      <p
        className={`mt-3 text-4xl font-black tracking-tight ${
          urgent ? 'text-red-600' : 'text-stone-950'
        }`}
      >
        {value}
      </p>
    </div>
  )
}
