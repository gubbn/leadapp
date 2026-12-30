export type PlaybookMonth = {
  key: string
  label: string
  shortLabel: string
  theme: string
  objective: string
  target: string
  tasks: string[]
}

export const originalMonths: PlaybookMonth[] = [
  {
    key: '2026-08',
    label: 'August 2026',
    shortLabel: 'Aug',
    theme: 'Campaign setup and target accounts',
    objective:
      'Prepare the first 100 accounts, campaign materials and reports.',
    target:
      '100 targets | landing page live | CRM ready | 2 case studies prepared',
    tasks: [
      'Create the first 100-account Nottinghamshire target list.',
      'Set CRM stages, next-action dates and lead-source fields.',
      'Create the IT Resilience Check landing page.',
      'Create the health-check PDF report template.',
      'Prepare two case studies from available material.',
      'Draft LinkedIn, email and follow-up message templates.',
      'Add 98% SLA and historic retention proof to sales material.',
      'Establish the Friday scoreboard and baseline numbers.',
    ],
  },
  {
    key: '2026-09',
    label: 'September 2026',
    shortLabel: 'Sep',
    theme: 'IT Resilience Check launch',
    objective:
      'Launch the IT Resilience Check through personal outreach and local relationships.',
    target:
      '60 first contacts | 4 checks | 5 partner conversations | 4 qualified opportunities',
    tasks: [
      'Make 15-20 personalised first contacts each week.',
      'Complete 15-20 prospect follow-ups each week.',
      'Publish an IT basics checklist.',
      'Publish a backup and recovery post.',
      'Attend one suitable Nottinghamshire networking event.',
      'Approach five referral partners.',
      'Complete at least four IT Resilience Checks.',
      'Record every renewal date or timing trigger discovered.',
    ],
  },
  {
    key: '2026-10',
    label: 'October 2026',
    shortLabel: 'Oct',
    theme: 'Cybersecurity awareness for staff',
    objective:
      'Share practical advice for staff during Cybersecurity Awareness Month.',
    target:
      '8 qualified opportunities | 6 checks | 3 proposals | 1 speaking opportunity',
    tasks: [
      'Publish a phishing-focused leadership post.',
      'Publish a practical MFA explainer.',
      'Create a one-page staff security checklist.',
      'Reference authoritative NCSC guidance.',
      'Invite target accounts to a security-focused Resilience Check.',
      'Offer one short partner or networking presentation.',
      'Complete at least six IT Resilience Checks.',
      'Revisit every September prospect with a dated next step.',
    ],
  },
  {
    key: '2026-11',
    label: 'November 2026',
    shortLabel: 'Nov',
    theme: 'IT budgets for 2027',
    objective:
      'Reach leadership teams while they are setting priorities and budgets for 2027.',
    target:
      '8 qualified opportunities | 6 checks | 4 proposals | 5 partner conversations',
    tasks: [
      'Create a 2027 IT priorities worksheet.',
      'Publish a guide to hidden IT costs.',
      'Post about continuity and replacement planning.',
      'Contact finance and operations leaders in target accounts.',
      'Ask every active prospect about 2027 plans and renewal dates.',
      'Approach five more referral partners.',
      'Complete at least six IT Resilience Checks.',
      'Issue proposals only where need, fit, timing and authority are understood.',
    ],
  },
  {
    key: '2026-12',
    label: 'December 2026',
    shortLabel: 'Dec',
    theme: 'IT cover over Christmas',
    objective:
      'Help customers check backups and support arrangements before the Christmas break.',
    target:
      '100% pipeline has next action | all proposals followed up | January diary seeded',
    tasks: [
      'Publish a holiday continuity checklist.',
      'Cover backup testing, alerts, access and emergency contacts.',
      'Send one useful December email to the database.',
      'Personally follow up every open proposal.',
      'Set January dates for prospects not ready to decide.',
      'Thank and reconnect with referral partners.',
      'Clean every open CRM record.',
      'Prepare January switching-provider content.',
      'Review Maya’s January posts, newsletter, blog and networking pack in HQ.',
      'Review Ben’s research queue and compare approved companies with the #ben report.',
    ],
  },
  {
    key: '2027-01',
    label: 'January 2027',
    shortLabel: 'Jan',
    theme: 'Switching IT providers',
    objective:
      'Follow up with prospects and explain how to plan a change of IT provider.',
    target:
      '10 qualified opportunities | 6 checks | 5+ proposals | six-month review complete',
    tasks: [
      'Publish: How to switch IT provider without disruption.',
      'Publish a 90-day IT priorities guide.',
      'Recontact every qualified prospect from the six months.',
      'Offer the IT Resilience Check to January decision-makers.',
      'Run a local breakfast, webinar or partner session.',
      'Complete at least six health checks.',
      'Request decisions or firm next dates on all proposals.',
      'Complete the six-month review and next-quarter plan.',
      'Review Maya’s phishing article and newsletter. Rehearse the networking talk and give Ben the approved summary.',
      'Ask Ben to identify suitable offices and prepare introductions about how staff report suspicious emails.',
    ],
  },
]

// Keep January and every existing task index shared with the original plan.
// Compass stores progress by month and task position.
const calendar: [string, string, string][] = [
  ['Microsoft 365 costs', 'licences that still renew after people leave', 'Ask finance leads who checks licence usage before renewal.'],
  ['Better helpdesk requests', 'the details that help resolve a support ticket', 'Ask office managers how staff report faults and track repeat issues.'],
  ['The people behind IT support', 'what happens when someone asks for help', 'Find teams that need a named person to coordinate support.'],
  ['Backups and recovery', 'how to check that a file can actually be restored', 'Ask operations managers which systems they would restore first.'],
  ['Devices and networks', 'when a device needs replacing and when a repair will do', 'Look for office moves, planned upgrades and ageing equipment.'],
  ['Cloud services', 'who can access shared files when teams work remotely', 'Ask team leads how they manage access across locations.'],
  ['IT planning for directors', 'how to budget for service continuity', 'Invite directors planning next year’s spend to review their IT priorities.'],
  ['Starters, leavers and access', 'a practical handover between HR and IT', 'Ask HR teams how they prepare accounts and remove access.'],
  ['AI and automation at work', 'a small repeatable task that can be automated safely', 'Ask managers where repetitive work delays customer service.'],
  ['Careers and skills in IT', 'the skills a good support team needs', 'Identify teams that need cover while they recruit or train staff.'],
  ['Common IT questions', 'straight answers to customers’ most frequent questions', 'Revisit open enquiries and agree the first follow-up date for January.'],
]

export const months2027: PlaybookMonth[] = [
  originalMonths[5],
  ...calendar.map(([theme, topic, outreach], index) => {
    const key = `2027-${String(index + 2).padStart(2, '0')}`
    const label = new Date(key + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    return {
      key, label, shortLabel: label.slice(0, 3), theme,
      objective: `Help local businesses understand ${topic}.`,
      target: 'Review the monthly content, check approved leads and agree next actions with directors.',
      tasks: [
        `Maya prepares a blog, newsletter and networking pack on ${topic}.`,
        'Review each item in HQ and share the approved talking points with Ben.',
        'Check the scheduled LinkedIn and Facebook posts against the publication record.',
        `Ben researches suitable offices. ${outreach}`,
        'Check existing relationships and contact restrictions before approving any introduction.',
        'Brief directors on agreed meetings, then record the outcome, owner and follow-up date in Compass.',
        'Compare enquiries, new companies and meetings with sales outcomes. Record one change for next month.',
      ],
    }
  }),
]

export const plans = {
  original: { label: 'Aug 2026 – Jan 2027', months: originalMonths },
  annual: { label: 'Jan – Dec 2027', months: months2027 },
}

export type PlanKey = keyof typeof plans

export const weeklyCommitments = [
  {
    key: 'research',
    label: 'Ben · Research review',
    commitment: 'Review Ben’s shortlist of 20 companies per working day. Approve suitable additions and check #ben in Compass.',
    time: '60 min',
  },
  {
    key: 'outreach',
    label: 'Personal outreach',
    commitment: 'Review Ben’s introductions and send 15–20 relevant first contacts across the team. Count only messages sent.',
    time: '90 min',
  },
  {
    key: 'follow-up',
    label: 'Follow-up and CRM',
    commitment: 'Complete 15–20 follow-ups across the team. Check Ben’s meeting briefs and log the next action.',
    time: '60 min',
  },
  {
    key: 'linkedin',
    label: 'Maya · Company pages',
    commitment: 'Review Maya’s LinkedIn and Facebook posts in HQ, confirm publication and route suitable replies to Ben.',
    time: '60 min',
  },
  {
    key: 'content',
    label: 'Maya · Monthly content',
    commitment: 'Review the blog, newsletter and networking pack separately. Pass the approved summary to Ben.',
    time: '60 min',
  },
  {
    key: 'scoreboard',
    label: 'Friday scoreboard',
    commitment: 'Reconcile HQ activity with Compass, review stalled opportunities and agree next week’s priorities.',
    time: '30 min',
  },
]

export const scorecardFields = [
  { key: 'targets', label: 'Target accounts in CRM' },
  { key: 'contacts', label: 'First contacts' },
  { key: 'followUps', label: 'Follow-ups' },
  { key: 'conversations', label: 'Meaningful conversations' },
  { key: 'checks', label: 'Health checks completed' },
  { key: 'opportunities', label: 'Qualified opportunities' },
  { key: 'proposals', label: 'Proposals issued' },
  { key: 'wins', label: 'Signed clients' },
  { key: 'contractValue', label: 'Annual contract value (£)' },
]

export const strategicTargets = [
  { label: 'Signed clients', core: '5-8', stretch: '10-15' },
  { label: 'Named targets', core: '200', stretch: '300' },
  { label: 'Health checks', core: '24', stretch: '36' },
  { label: 'Qualified opportunities', core: '30', stretch: '50' },
  { label: 'Proposal conversion', core: '30%', stretch: '40%' },
]

export const strategyPillars = [
  {
    label: 'Who we serve',
    value: 'Local offices with 5–100 IT users within 50 miles of NG22 9RU.',
    detail: 'Ben checks the working office in Yorkshire, Nottinghamshire, Lincolnshire or Leicestershire and identifies the decision maker.',
  },
  {
    label: 'Lead offer',
    value: 'A free 30-minute IT Resilience Check with a useful written report.',
    detail: 'Maya turns the monthly theme into useful posts, a blog, a newsletter and a networking pack.',
  },
  {
    label: 'From interest to a meeting',
    value: 'Ben reviews enquiries and prepares a personal introduction.',
    detail: 'Nikki approves each action in HQ. Directors lead discovery and agree the next step with the prospect.',
  },
  {
    label: 'Commercial outcome',
    value: 'Turn meaningful conversations into checks, proposals and managed support clients.',
    detail: 'The August–January plan targets 5–8 new clients, with a stretch goal of 10–15.',
  },
]

export const scorecardTargetsByMonth: Record<string, Partial<Record<(typeof scorecardFields)[number]['key'], number>>> = {
  '2026-08': { targets: 100 },
  '2026-09': { contacts: 60, checks: 4, opportunities: 4 },
  '2026-10': { checks: 6, opportunities: 8, proposals: 3 },
  '2026-11': { checks: 6, opportunities: 8, proposals: 4 },
  '2026-12': {},
  '2027-01': { checks: 6, opportunities: 10, proposals: 5 },
}

export const brandGuardrails = [
  'Make every message useful before asking for a meeting.',
  'Use plain English and explain why a recommendation matters.',
  'Show people, service and outcomes - not generic pictures of servers.',
  'Never use fear, jargon or inflated security promises.',
  'Leave prospects feeling understood, reassured, confident and unpressured.',
]
