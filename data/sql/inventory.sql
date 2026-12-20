WITH cases AS (
    SELECT scenario_id, case_type, difficulty, is_active, content->>'contentVersion' AS version,
           coalesce(content #>> '{scenarioData,jobPosting,companyName}',
                    content #>> '{scenarioData,sideJobPosting,companyName}') AS company
    FROM scenario_case
)
SELECT scenario_id, case_type, difficulty, company, grouping(case_type,difficulty,company) AS level,
       count(*) AS total_cases, count(*) FILTER (WHERE is_active) AS active_cases,
       count(*) FILTER (WHERE version IS NULL) AS legacy_cases,
       count(*) FILTER (WHERE version = '2.0') AS v2_cases,
       count(*) FILTER (WHERE version <> '2.0') AS other_version_cases,
       count(*) FILTER (WHERE is_active AND version = '2.0'
                         AND difficulty IN ('EASY','MEDIUM','HARD')) AS allocation_candidates
FROM cases
GROUP BY GROUPING SETS ((scenario_id), (scenario_id, case_type), (scenario_id, difficulty),
                        (scenario_id, company), (scenario_id, case_type, difficulty, company))
ORDER BY scenario_id, level, case_type, difficulty, company
