import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('RepoDigger ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-main">
          <div className="container" style={{ maxWidth: '560px', marginTop: '40px' }}>
            <section className="card section-stack" role="alert">
              <h2 className="card-title" style={{ margin: 0 }}>
                Something went wrong / Kuch masla aa gaya
              </h2>
              <p className="field-hint" style={{ margin: 0 }}>
                An unexpected error occurred. Please reload the page to continue. / Koi technical
                masla aa gaya hai. Page dubara reload karein.
              </p>
              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => window.location.reload()}
                >
                  Reload
                </button>
              </div>
            </section>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
