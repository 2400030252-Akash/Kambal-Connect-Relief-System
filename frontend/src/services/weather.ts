import type { State, WeatherForecast } from '../types/domain'
export interface WeatherService {
  forecast(state: State): WeatherForecast[]
}
export const localWeather: WeatherService = { forecast: (state) => state.forecasts }
