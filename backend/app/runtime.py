from .ai import AIService
from .auth import auth_limiter
from .game import Game
from .hub import MatchHub

hub = MatchHub()
game = Game(hub)
ai = AIService()


def reset_runtime_state() -> None:
    """Test helper: clear in-memory hub, AI providers and auth limiter."""
    hub.reset()
    ai.set_providers([])
    auth_limiter.reset()
