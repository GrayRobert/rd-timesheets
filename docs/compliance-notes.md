# Compliance and data protection notes

Not legal or tax advice. Check with your tax adviser and data protection officer.

## Tax
- The tool records evidence and produces reports. The company and its advisers decide what is claimed.
- Time records are one source of evidence. They are not the legal test. They support credibility by showing contemporaneous records and visible exclusions.
- Keep records for the retention period your adviser specifies for the claim.
- Qualification wording and thresholds change. Keep questions configurable and review against current Revenue guidance each year.

## Personal data
Time records are personal data about employees, and qualifications and skill levels in the evidence pack are too.
- Purpose: tax credit support and internal costing. Do not reuse for performance monitoring without a separate assessment.
- Data minimisation: store hours, item keys, short descriptions. Avoid free-text that includes customer data.
- Legal basis and employee information: the employer should document the basis and tell staff what is recorded.
- Because data lives in the employer's own Google account, the employer remains controller and Google acts as its processor under the Workspace terms. The tool's author operates no server and receives no data.
- Access: restrict the Sheet to people who need it. Reviewers and approvers should be named.
- LLM use: text sent to an LLM provider leaves the browser. Use a provider and plan whose terms fit your policy. Do not send customer data or personal data about staff. The tool should show what will be sent before sending.
- Run a DPIA-style check before use if your policy requires one.

## Security
- Access token in memory only. API keys in memory only. Nothing secret in localStorage.
- Sheet writes use RAW input to avoid formula injection. Sanitise leading formula characters on CSV export.
- Strict Content Security Policy on the hosted page, no third-party scripts beyond the Google Identity Services library.
- Locked periods are append-only in intent: reopen is recorded with who and why.
- OAuth app verification by Google is required for use beyond a small number of users.

## Evidence pack
- Keep source material (design notes, experiment logs, benchmarks) in the company's own systems and link to them. Do not paste confidential material into the tool unless needed.
- The pack should be reproducible from the recorded data, with version numbers for the qualification decisions used.
