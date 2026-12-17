# Los Angeles tiers (draft, 2026-12-17)

Source: docs/evidence/v2/la_mapping_check.json (dataset 2cy6-i7zn plus 73a2-6ar5, 365 days). Fix times are whole days, floored.

| Label | LA type | Live open check | Fix time | Filing |
|---|---|---|---|---|
| abandoned_vehicle | none (not handled) | no | no | not offered |
| blocked_sidewalk | Obstructions | yes | yes (n=14141, median 1d, p75 5d) | MyLA311 web/app link |
| blocking_driveway | none (not handled) | no | no | not offered |
| curb_ramp_defect | Report a Sidewalk Problem | no | no | MyLA311 web/app link |
| encampment | Homeless Encampment | no | no | MyLA311 web/app link |
| garbage_debris | Illegal Dumping Item Pickup | yes | yes (n=465378, median 1d, p75 4d) | MyLA311 web/app link |
| graffiti | Graffiti Removal | yes | yes (n=194491, median 0d, p75 2d) | MyLA311 web/app link |
| illegal_posting | Illegal Sign Removal, News Rack Issues | yes | yes (n=5266, median 1d, p75 4d) | MyLA311 web/app link |
| litter_receptacle | Public Street Receptacles | yes | yes (n=3972, median 1d, p75 3d) | MyLA311 web/app link |
| parked_on_sidewalk | none (not handled) | no | no | not offered |
| pavement_defect | Street Pavement Issues | yes | yes (n=37510, median 4d, p75 10d) | MyLA311 web/app link |
| sewer_flooding | Flooding | yes | yes (n=3728, median 0d, p75 5d) | MyLA311 web/app link |
| sewer_vent_cover | none (not handled) | no | no | not offered |
| sidewalk_defect | Report a Sidewalk Problem | no | no | MyLA311 web/app link |
| streetlight | Streetlight Repair Services | yes | yes (n=18653, median 77d, p75 145d) | MyLA311 web/app link |
| traffic_sign | Traffic Sign Issues | yes | yes (n=3161, median 2d, p75 14d) | MyLA311 web/app link |
| tree_issue | Tree Emergency; Tree Obstruction; Street Tree Inspection | yes | yes (n=25573, median 1d, p75 8d) | MyLA311 web/app link |

Notes: encampment, sidewalk_defect and curb_ramp_defect never leave status Reported, so no open check or fix time. Streetlight fix time is biased low (many cases still in Workorder Created). Vehicle and driveway labels have no LA type (only coarse Parking Issues).
