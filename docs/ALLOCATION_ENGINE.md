# How Kambal Connect allocates supplies

A shelter reports how many residents need blankets and which other items are missing. The coordinator asks for a draft. The system scores each shelter, finds trips that fit the supplies and vehicles, and shows the remaining gaps. People can inspect and change a proposal before any stock is reserved.

**The demonstration starts with 390 blankets needed and 300 free.** With sufficient driver capacity, the calculated draft covers 300 and leaves 90 unmet. Changing stock or taking drivers off duty can change that result. A language model has no role in the calculation.

## 1. Count what is still needed

Blanket need is the number of residents minus blankets already at the shelter, floored at zero. For clothing, the system uses open requests minus receipts. Each new report replaces the previous open report for that shelter, keeping its history. Plans exclude quantities already committed to another delivery. This prevents two plans from promising the same supplies or covering the same need.

Each warehouse provides a count by category. Free units equal physical stock minus all reservations. A jacket cannot satisfy a blanket request.

## 2. Score the shelter

Each factor is clipped to the interval from zero to one. The numbers below are configurable weights and demonstration assumptions.

| Factor | Calculation before clipping | Weight | Interpretation |
| --- | --- | ---: | --- |
| Shortage | Largest outstanding quantity for any one item ÷ 60 | 35% | A gap of 60 units earns all shortage points. Taking the maximum avoids adding unlike items together. |
| Vulnerability | (Children + elderly residents) ÷ 24 | 30% | The count saturates at 24. |
| Cold | (13 − synthetic overnight low in °C) ÷ 10 | 20% | A low of 13°C earns zero cold points and 3°C earns all of them. |
| Waiting | Hours since the shelter report ÷ 24 | 15% | One day earns all waiting points. |

The default score is **100 × (0.35 × shortage + 0.30 × vulnerability + 0.20 × cold + 0.15 × waiting)**. Scores of at least 80 are Critical, 60 to below 80 High, 40 to below 60 Medium, and below 40 Low. Distance enters the transport decision only. Two equally vulnerable shelters have the same priority if all four inputs match, wherever they are located.

Use **Weights** to change the percentages. The API accepts values between zero and one that sum to one. Missing factors are listed and excluded, and the available weights are rescaled to sum to one. For instance, a missing forecast leaves 80% of the original weight, so the other three contributions are divided by 0.80. With no usable positive weight the calculation fails explicitly. A known count of zero remains a valid input.

**Example from the [saved explanation](phase-2-explanation.png).** Yamuna Haven had a gap of 65, 34 vulnerable residents and a synthetic low of 4°C. Those contributed 35, 30 and 18 points. Waiting contributed 0.08, for a total of **83.08, Critical**. The stored draft keeps its inputs and score. Live scores can rise with waiting time.

The thresholds and weights are for decision support. They have no medical or humanitarian validation. The synthetic forecast is shared across the demo area and the vulnerability count assumes separate age groups.

## 3. Find a feasible distribution

Google OR-Tools CP-SAT considers combinations of shelter, matching depot stock and available volunteer. For each combination, it chooses whole numbers of units `q` and trips `t`. A volunteer with capacity 45 can deliver 70 units in two trips of 35. A 70-unit single trip would fail validation.

- `t ≤ q ≤ capacity × t`. Every trip carries at least one item and fits the vehicle.
- The sum shipped from a depot for an item cannot exceed its free quantity.
- The sum sent to a shelter for an item cannot exceed its remaining need.
- Each eligible volunteer can be recommended for at most five sequential trips per plan, across all categories. Only one delivery may be active for that person at a time.
- Unmet demand is allowed. A shortage produces a partial plan, and zero feasible trips produce an explanation.

The solver optimizes in this order. After each proven optimum it fixes that result before moving on.

1. Maximize the sum of **units × shelter score**. A unit sent to a higher-scoring shelter has greater value.
2. Maximize total units fulfilled while keeping the first result.
3. Minimize units multiplied by depot-to-shelter distance.
4. Minimize trip count to avoid unnecessary splitting.
5. Minimize the sum of pickup distance, delivery distance and a workload penalty for each trip. Each prior completed trip adds two cost units to that volunteer's estimate.

This is a network-wide choice. The nearest warehouse to one shelter may need to serve another shelter. The third objective measures distance weighted by quantity. The last objective accounts for trips and volunteer locations. Haversine distances use an Earth radius of 6,371 km and are rounded to 0.01 km. All are straight-line estimates. Road conditions, traffic, travel times, item weights, return journeys and shift scheduling are outside this model.

Sorted identifiers, integer scores and distances in hundredths, one search worker and a fixed seed of 7 make runs reproducible for the same inputs, timestamp and solver version. Each stage has a search budget of 0.35 OR-Tools deterministic time units. When the limit is reached, the UI labels the best feasible result found. If no feasible result is available within the budget, the API reports an error. Split loads are balanced into individual trips.

## 4. Let the coordinator review and confirm

[The desktop draft](phase-2-draft.png) includes the extra sample intake, with **13 trips across all categories**. [The mobile draft](phase-2-phone.png) uses the seed directly and has **12 trips**. Both allocate 300 blankets. The plan details show the source's free stock when selected, the trip load, the shelter's total allocation, the unmet balance, score contributions and the driver's capacity.

A coordinator can change quantity, source, volunteer or dispatch priority, or cancel a proposal. A reason is mandatory. Dispatch priority affects queue order and preserves the original score. Editing a priority does not redistribute units automatically. The backend checks the whole draft again and keeps the previous and revised values.

Confirmation reserves supplies. A suggested driver can claim the trip, as can another eligible volunteer. Pinning a driver during review assigns them on confirmation. Delivery completion credits the shelter and reduces the physical and reserved counts together. Retrying a completed delivery cannot deduct the stock again.

## 5. Repair a cancelled trip

In the [recorded run](phase-2-replacement.png), Rohan Sen cancelled a five-blanket trip before pickup. The service excluded him, filtered out busy and undersized vehicles, then ranked candidates by pickup distance, destination distance and workload. Equal costs use the volunteer ID. Kabir Joshi was the lowest-cost eligible replacement. The same five units stayed reserved. Completing the trip moved coverage from 45 to 50 and outstanding demand from 390 to 385.

If nobody qualifies, the trip waits for reassignment and the dashboard raises an alert. If the supplies may already be with a driver, the trip is frozen for coordinator review. A verified return allows another search. A verified handoff to the shelter records completion.

The [engineering handoff](PHASE_2_HANDOFF.md) covers the SQLite transaction, event history, REST API and tests. The implementation lives in [priority.py](../backend/app/services/priority.py), [optimizer.py](../backend/app/services/optimizer.py), [planning.py](../backend/app/services/planning.py) and [replanning.py](../backend/app/services/replanning.py).
