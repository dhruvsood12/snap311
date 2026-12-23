# San Diego tiers (measured 2026-12-17)

Source: docs/evidence/v2/sd_mapping_check.json. Fix time is median and p75 days from date_requested to date_closed for status Closed cases requested in the last 365 days; cases still open are excluded, so slow types look faster than they are.

Note added 2026-12-23: the `curb_ramp_defect` row is kept as measured. In #213 the pack split its Pavement Maintenance details into one request type each (`contracts/jurisdictions/sd.json`).

| Label | SD type | Open check | Fix time | Filing |
|---|---|---|---|---|
| abandoned_vehicle | Parking - 72-Hours | yes (5,813 open rows, 2,493 in 30 days) | yes (n=48,418, median 15.22 d, p75 30.56 d) | Get It Done web or app |
| blocked_sidewalk | none | no | no | not handled: no Get It Done type for objects blocking a sidewalk; nearest are Vegetation Encroachment (private plants) and Right-of-Way Code Enforcement/Trenches, neither the same issue |
| blocking_driveway | Parking Violation / Blocked Driveway | yes (12 open rows, 8 in 30 days) | yes (n=1,339, median 0.39 d, p75 1.15 d) | Get It Done web or app |
| curb_ramp_defect | Pavement Maintenance / DAMAGED CURB, CONCRETE CURB RAMPS REPAIR ISSUE; Sidewalk Repair Issue / Curb Maintenance | yes (3,265 open rows, 25 in 30 days) | yes (n=59, median 18.43 d, p75 62.95 d) | Get It Done web or app |
| encampment | Encampment | yes (1,793 open rows, 854 in 30 days) | yes (n=44,010, median 5.42 d, p75 11.28 d) | Get It Done web or app |
| garbage_debris | Illegal Dumping / Illegal Dumping | yes (901 open rows, 413 in 30 days) | yes (n=23,538, median 2.4 d, p75 4.47 d) | Get It Done web or app |
| graffiti | Graffiti - Public; Graffiti - Private | yes (1,624 open rows, 156 in 30 days) | yes (n=12,337, median 6.25 d, p75 16.36 d) | Get It Done web or app |
| illegal_posting | none | no | no | not handled: no Get It Done type for illegal posters or flyers in the service-name list of the open file or the 365-day closed files |
| litter_receptacle | Trash/Recycling Collection / Street Litter Container | yes (12 open rows, 4 in 30 days) | yes (n=219, median 8.61 d, p75 21.34 d) | Get It Done web or app |
| parked_on_sidewalk | Parking Violation / Sidewalk | yes (74 open rows, 12 in 30 days) | yes (n=3,009, median 0.51 d, p75 1.34 d) | Get It Done web or app |
| pavement_defect | Pothole | yes (1,099 open rows, 852 in 30 days) | yes (n=13,026, median 3.48 d, p75 9.54 d) | Get It Done web or app |
| sewer_flooding | none | no | no | not handled: no sewer type in Get It Done; the nearest, Street Flooded and Stormwater, is storm water, not sanitary sewer |
| sewer_vent_cover | none | no | no | not handled: no Get It Done type for sewer vent covers |
| sidewalk_defect | Sidewalk Repair Issue (all details) | yes (15,076 open rows, 223 in 30 days) | yes (n=1,010, median 21.31 d, p75 51.28 d) | Get It Done web or app |
| streetlight | Street Light Maintenance (all details) | yes (14,107 open rows, 856 in 30 days) | yes (n=2,938, median 57.29 d, p75 139.37 d) | Get It Done web or app |
| traffic_sign | Traffic Sign Maintenance; ROW Maintenance / SIGN - MAINT * | yes (3,686 open rows, 261 in 30 days) | yes (n=1,962, median 19.48 d, p75 69.63 d) | Get It Done web or app |
| tree_issue | Tree Maintenance (all details) | yes (1,941 open rows, 404 in 30 days) | yes (n=4,679, median 4.59 d, p75 29.22 d) | Get It Done web or app |
