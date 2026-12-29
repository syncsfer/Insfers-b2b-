// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IToken {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @title Holds
/// @notice Escrow a customer funds, which the merchant captures or returns.
/// @dev No owner, no fee and no upgrade path: nobody but the two parties can
///      move a hold. One deployment serves every merchant. It is deployed with
///      CREATE2, so its address is the same on every network.
///      Not audited. Use on test networks only until it has been.
contract Holds {
    struct Hold {
        address payer;
        address merchant;
        address token;
        uint64 expiresAt;
        uint256 amount;
        uint256 captured;
        uint256 released;
    }

    uint64 public constant MIN_DURATION = 1 hours;
    uint64 public constant MAX_DURATION = 30 days;

    mapping(bytes32 => Hold) public holds;

    event Opened(bytes32 indexed id, address indexed payer, address indexed merchant, uint256 amount, uint64 expiresAt);
    event Captured(bytes32 indexed id, uint256 amount);
    event Released(bytes32 indexed id, uint256 amount);

    /// @notice The id covers every term, so nobody can occupy a merchant's
    ///         reference with a hold on different terms.
    function holdId(bytes32 ref, address merchant, address token, uint256 amount, uint64 duration)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(ref, merchant, token, amount, duration));
    }

    /// @notice The customer deposits the full amount. The clock starts now.
    function open(bytes32 ref, address merchant, address token, uint256 amount, uint64 duration)
        external
        returns (bytes32 id)
    {
        require(merchant != address(0) && amount > 0, "Holds: bad terms");
        require(duration >= MIN_DURATION && duration <= MAX_DURATION, "Holds: bad duration");
        id = holdId(ref, merchant, token, amount, duration);
        require(holds[id].payer == address(0), "Holds: already funded");

        uint64 expiresAt = uint64(block.timestamp) + duration;
        holds[id] = Hold(msg.sender, merchant, token, expiresAt, amount, 0, 0);
        emit Opened(id, msg.sender, merchant, amount, expiresAt);
        require(IToken(token).transferFrom(msg.sender, address(this), amount), "Holds: deposit failed");
    }

    /// @notice The merchant takes some or all of what is left, before expiry.
    function capture(bytes32 id, uint256 amount) external {
        Hold storage h = holds[id];
        require(msg.sender == h.merchant, "Holds: not the merchant");
        require(block.timestamp < h.expiresAt, "Holds: expired");
        require(amount > 0 && amount <= h.amount - h.captured - h.released, "Holds: bad amount");
        h.captured += amount;
        emit Captured(id, amount);
        require(IToken(h.token).transfer(h.merchant, amount), "Holds: transfer failed");
    }

    /// @notice Returns everything left to the customer. The merchant can do
    ///         this at any time, and after expiry anyone can.
    function release(bytes32 id) external {
        Hold storage h = holds[id];
        uint256 left = h.amount - h.captured - h.released;
        require(left > 0, "Holds: nothing held");
        require(msg.sender == h.merchant || block.timestamp >= h.expiresAt, "Holds: not yet");
        h.released += left;
        emit Released(id, left);
        require(IToken(h.token).transfer(h.payer, left), "Holds: transfer failed");
    }
}
