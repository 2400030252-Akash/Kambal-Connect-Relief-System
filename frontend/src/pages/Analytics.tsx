import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Legend,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts'
import {
  UsersRound,
  HandHeart,
  PackageCheck,
  Truck,
  HouseHeart,
  ChartPie,
  UserRoundCheck,
  ClipboardList,
} from 'lucide-react'
import { ProgressStrip } from '../components/Operations'
import { useDemo } from '../hooks/useDemo'
import { Heading, Panel, Metric, Note } from '../components/UI'
import { need, sum } from '../services/analytics'
import { pct } from '../utils/format'
import { priorities } from '../types/domain'
function Donut({ data, colors }: { data: { name: string; value: number }[]; colors: string[] }) {
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <PieChart>
          <Pie
            isAnimationActive={false}
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius="55%"
            outerRadius="84%"
            paddingAngle={2}
          >
            {data.map((d, i) => (
              <Cell key={d.name} fill={colors[i]} />
            ))}
          </Pie>
          <Tooltip />
          <Legend
            formatter={(name) => name + ' (' + data.find((d) => d.name === name)?.value + ')'}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
export default function Analytics() {
  const { s, m, live } = useDemo()
  const demand = s.shelters.map((h) => ({
    name: h.name.split(' ')[0],
    Demand: need(h),
    'Draft or confirmed': sum(
      s.allocations.filter(
        (a) =>
          a.shelterId === h.id &&
          a.status !== 'Delivered' &&
          (!a.category || a.category === 'Blankets'),
      ),
      (a) => a.quantity,
    ),
  }))
  const delivery = (
    live
      ? [
          'Planned',
          'Reserved',
          'Assigned',
          'In Transit',
          'Awaiting reassignment',
          'Review required',
          'Delivered',
        ]
      : ['Planned', 'Assigned', 'In Transit', 'Delivered']
  ).map((name) => ({
    name,
    value: s.allocations.filter((a) => a.status === name).length,
  }))
  return (
    <>
      <Heading title="Impact Analytics" subtitle="Delhi NCR · All demo activity" />
      <Note>
        Only completed blanket deliveries count toward people covered, assuming one blanket per
        person. Planned and assigned supplies are tracked separately.
      </Note>
      <ProgressStrip impact />
      {live && (
        <small>
          Reassignment success · {live.metrics.successes} of {live.metrics.attempts} searches.
          Custody reviews are counted separately from replacement attempts.
        </small>
      )}
      <div className="metrics">
        <Metric
          label="People needing support"
          value={m.demand}
          icon={UsersRound}
          color="orange"
          detail="Current blanket need"
        />
        <Metric
          label="People covered"
          value={m.covered}
          icon={HandHeart}
          color="green"
          detail="Completed deliveries"
        />
        <Metric
          label="Remaining shortfall"
          value={m.gap}
          icon={ClipboardList}
          color="red"
          danger={m.gap > 0}
          detail="After free and committed stock"
        />
        <Metric
          label="Supplies distributed"
          value={m.distributed}
          icon={PackageCheck}
          detail="Items delivered"
        />
        <Metric
          label="Inventory utilization"
          value={m.utilization + '%'}
          icon={ChartPie}
          color="violet"
          detail="Delivered / total handled"
        />
        <Metric
          label="Shelters reached"
          value={pct(m.reached, s.shelters.length) + '%'}
          icon={HouseHeart}
          detail={m.reached + ' of ' + s.shelters.length + ' shelters'}
        />
        <Metric
          label="Delivery completion"
          value={m.completion + '%'}
          icon={Truck}
          color="green"
          detail={
            m.delivered.length +
            ' of ' +
            (live?.metrics.jobCount ?? s.allocations.length) +
            ' assignments'
          }
        />
        <Metric
          label="Volunteer participation"
          value={pct(m.participation, s.volunteers.length) + '%'}
          icon={UserRoundCheck}
          color="orange"
          detail={m.participation + ' of ' + s.volunteers.length + ' volunteers'}
        />
      </div>
      <Panel title="Allocation vs. demand" extra={<small>Blankets</small>}>
        <div className="chart">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={demand} margin={{ top: 10, right: 12, bottom: 5, left: -15 }}>
              <CartesianGrid strokeDasharray="4 4" vertical={false} />
              <XAxis
                interval={0}
                angle={-32}
                textAnchor="end"
                height={60}
                dataKey="name"
                tickLine={false}
                axisLine={false}
                fontSize={11}
              />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} fontSize={12} />
              <Tooltip />
              <Legend />
              <Bar
                isAnimationActive={false}
                dataKey="Demand"
                fill="#324965"
                radius={[4, 4, 0, 0]}
                maxBarSize={34}
              />
              <Bar
                isAnimationActive={false}
                dataKey="Draft or confirmed"
                fill="#fa803e"
                radius={[4, 4, 0, 0]}
                maxBarSize={34}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <div className="split">
        <Panel title="Delivery status">
          <Donut
            data={delivery}
            colors={
              live
                ? ['#94a3b8', '#8057ce', '#e99c2e', '#397dd5', '#ca4d33', '#c03765', '#219675']
                : ['#94a3b8', '#e99c2e', '#397dd5', '#219675']
            }
          />
        </Panel>
        <Panel title="Shelter priority">
          <Donut
            data={priorities.map((name) => ({
              name,
              value: s.shelters.filter((h) => h.priority === name).length,
            }))}
            colors={['#e54c4c', '#f69532', '#4988df', '#24a67b']}
          />
        </Panel>
      </div>
    </>
  )
}
