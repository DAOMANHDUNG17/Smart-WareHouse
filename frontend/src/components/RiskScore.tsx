import { Progress } from 'antd';
import { colors } from '../theme';

export const riskColor = (risk: number) => risk >= 85 ? colors.error : risk >= 70 ? colors.warning : '#5464a8';
export const RiskScore = ({ value }: { value: number }) => <div className="risk"><strong style={{ color: riskColor(value) === colors.warning ? '#8f5a00' : riskColor(value) }}>{value}</strong>
  <Progress percent={value} showInfo={false} strokeColor={riskColor(value)} size="small" aria-label={`Rủi ro ${value} trên 100`} /></div>;
