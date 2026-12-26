// Without this, one mistake in a page leaves the visitor with an empty white screen.
import { Component } from 'react';

export class CrashGuard extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="state" role="alert">
        <h1>This page could not be shown</h1>
        <p>Please load it again. If you still see this, please tell us.</p>
        <p><small>{String(this.state.error.message).slice(0, 200)}</small></p>
        <p><button type="button" className="btn red" onClick={() => window.location.reload()}>Load again</button> <a href="/">Home page</a></p>
      </div>
    );
  }
}
