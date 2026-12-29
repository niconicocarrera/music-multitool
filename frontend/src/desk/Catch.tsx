import { Component, type ReactNode } from 'react'

/** Shows `fallback` when something inside breaks or fails to download, so the rest of the page stays up. */
export class Catch extends Component<{ children: ReactNode; fallback: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  render() {
    return this.state.broken ? this.props.fallback : this.props.children
  }
}
